const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDir, writeFile, installFakeGraphify } = require('./fixtures');
const { configure, gitRepo, runHook, additionalContext } = require('./hooks-helpers');

const commit = (command, cwd) => ({ tool_name: 'Bash', tool_input: { command }, cwd });

test('pre-commit: un comando che non è git non interviene', () => {
  const { dir } = gitRepo('pc-nogit');
  configure(dir);
  const r = runHook('pre-commit-reminder.js', commit('ls -la'), { dir });
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.stdout, '');
});

test('pre-commit: un progetto senza config non interviene', () => {
  const { dir, git } = gitRepo('pc-noconf');
  writeFile(path.join(dir, 'src', 'a.ts'), 'x');
  git('add', '-A');
  const r = runHook('pre-commit-reminder.js', commit('git commit -m x'), { dir });
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.stdout, '');
});

test('pre-commit: codice senza spec, UI, i18n e JSDoc producono i promemoria', () => {
  const { dir, git } = gitRepo('pc-remind');
  configure(dir);
  writeFile(path.join(dir, 'src', 'a.ts'), 'x');
  writeFile(path.join(dir, 'src', 'app.scss'), 'x');
  writeFile(path.join(dir, 'src', 'assets', 'i18n', 'it-IT.json'), '{}');
  git('add', '-A');
  const r = runHook('pre-commit-reminder.js', commit('git commit -m x'), { dir });
  assert.strictEqual(r.code, 0);
  const text = additionalContext(r.stdout);
  assert.match(text, /Codice senza spec/);
  assert.match(text, /UI toccata/);
  assert.match(text, /File i18n nel commit/);
  assert.match(text, /JSDoc sui metodi/);
});

test('pre-commit: un componente React (.tsx, .jsx) conta come UI toccata', () => {
  ['Button.tsx', 'Button.jsx'].forEach(name => {
    const { dir, git } = gitRepo('pc-react-ui');
    configure(dir, { framework: { name: 'react', version: 19 } });
    writeFile(path.join(dir, 'src', name), 'x');
    git('add', '-A');
    const r = runHook('pre-commit-reminder.js', commit('git commit -m x'), { dir });
    assert.match(additionalContext(r.stdout), /UI toccata/);
  });
});

test('pre-commit: con lo spec nel commit il promemoria sul codice senza spec non compare', () => {
  const { dir, git } = gitRepo('pc-spec');
  configure(dir, { docs: { jsdoc: false, generate: null, dir: null } });
  writeFile(path.join(dir, 'src', 'a.ts'), 'x');
  writeFile(path.join(dir, 'src', 'a.spec.ts'), 'x');
  git('add', '-A');
  const r = runHook('pre-commit-reminder.js', commit('git commit -m x'), { dir });
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.stdout, '', 'nessun promemoria atteso');
});

test('pre-commit: commit su un branch protetto è bloccato', () => {
  const { dir, git } = gitRepo('pc-prot');
  configure(dir);
  git('checkout', '-q', '-b', 'main');
  writeFile(path.join(dir, 'src', 'a.spec.ts'), 'x');
  git('add', '-A');
  const r = runHook('pre-commit-reminder.js', commit('git commit -m x'), { dir });
  assert.strictEqual(r.code, 2);
  assert.match(r.stderr, /branch protetto/);
});

test('pre-commit: push verso il branch protetto è bloccato, verso un altro no', () => {
  const { dir, git } = gitRepo('pc-push');
  configure(dir);
  const blocked = runHook('pre-commit-reminder.js', commit('git push origin main'), { dir });
  assert.strictEqual(blocked.code, 2);
  assert.match(blocked.stderr, /branch protetto/);
  const allowed = runHook('pre-commit-reminder.js', commit('git push origin develop'), { dir });
  assert.strictEqual(allowed.code, 0);
  assert.strictEqual(allowed.stdout, '');
});

test('graphify refresh dopo un Edit: avvia il rebuild staccato e scrive nel log', () => {
  const dir = tmpDir('gr-hook');
  const home = tmpDir('gr-home');
  configure(dir);
  writeFile(path.join(dir, 'src', 'a.ts'), 'x');
  writeFile(path.join(dir, 'graphify-out', 'graph.json'), '{"nodes":[],"links":[]}');
  const bin = installFakeGraphify();
  const r = runHook('post-graphify-refresh.js', { tool_input: { file_path: path.join(dir, 'src', 'a.ts') } }, {
    dir,
    env: { HOME: home, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
  });
  assert.strictEqual(r.code, 0);
  assert.ok(fs.existsSync(path.join(home, '.cache', 'frontend-kit', 'graphify-rebuild.log')), 'log del rebuild atteso');
});

test('graphify refresh: un file fuori dal grafo non avvia nulla', () => {
  const dir = tmpDir('gr-none');
  const home = tmpDir('gr-none-home');
  configure(dir);
  const r = runHook('post-graphify-refresh.js', { tool_input: { file_path: path.join(dir, 'x.ts') } }, { dir, env: { HOME: home } });
  assert.strictEqual(r.code, 0);
  assert.strictEqual(fs.existsSync(path.join(home, '.cache', 'frontend-kit')), false);
});

test('promemoria di fine turno: modifiche senza test lanciati, poi test lanciato', () => {
  const dir = tmpDir('stop');
  configure(dir);
  const transcript = path.join(dir, 't.jsonl');
  const edit = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: path.join(dir, 'src', 'a.ts') } }] } };
  fs.writeFileSync(transcript, JSON.stringify(edit) + '\n');
  const pending = runHook('stop-test-reminder.js', { transcript_path: transcript }, { dir });
  assert.strictEqual(pending.code, 0);
  assert.match(JSON.parse(pending.stdout).systemMessage, /senza lanciare i test/);
  const run = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'pnpm test' } }] } };
  fs.writeFileSync(transcript, JSON.stringify(edit) + '\n' + JSON.stringify(run) + '\n');
  const done = runHook('stop-test-reminder.js', { transcript_path: transcript }, { dir });
  assert.strictEqual(done.stdout, '');
});
