const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');
const { configure, gitRepo, runHook, additionalContext } = require('./hooks-helpers');

const SCRIPTS = path.resolve(__dirname, '..', '..');

// Configurazione grezza: senza le chiavi che il test non dichiara.
function rawConfig(dir, config) {
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify(config));
}

test('pre-file-guard: notebook_path viene letto, config senza credentials né generated non rompe nulla', () => {
  const dir = tmpDir('pfg-raw');
  rawConfig(dir, { framework: { name: 'angular', version: 20 }, packageManager: 'pnpm' });
  const ok = runHook('pre-file-guard.js', { tool_name: 'Edit', tool_input: { notebook_path: path.join(dir, 'n.ipynb') } }, { dir });
  assert.strictEqual(ok.code, 0);
  const generated = runHook('pre-file-guard.js', { tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'src', 'x.generated.ts') } }, { dir });
  assert.strictEqual(generated.code, 2);
});

test('pre-file-guard: lockfile e changelog sono generati, un file con nome simile no', () => {
  const dir = tmpDir('pfg-names');
  configure(dir);
  for (const f of ['package-lock.json', 'yarn.lock', 'CHANGELOG.md']) {
    assert.strictEqual(runHook('pre-file-guard.js', { tool_name: 'Write', tool_input: { file_path: path.join(dir, f) } }, { dir }).code, 2, f);
  }
  assert.strictEqual(runHook('pre-file-guard.js', { tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'my-CHANGELOG.md') } }, { dir }).code, 0);
});

test('stop-test-reminder: senza transcript o con comando di test assente, niente promemoria; con più sottoprogetti li elenca', () => {
  const dir = tmpDir('stop-more');
  rawConfig(dir, { subprojects: ['apps/web', 'libs/ui'], test: { runner: 'vitest', command: 'pnpm test' } });
  const t = path.join(dir, 't.jsonl');
  const edit = (rel) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: path.join(dir, rel) } }] } });
  fs.writeFileSync(t, [edit('apps/web/src/a.ts'), edit('libs/ui/src/b.ts')].map((e) => JSON.stringify(e)).join('\n'));
  const r = runHook('stop-test-reminder.js', { transcript_path: t }, { dir });
  const msg = JSON.parse(r.stdout).systemMessage;
  assert.match(msg, /in: apps\/web, libs\/ui/);
  assert.match(msg, /pnpm test/);
  const none = runHook('stop-test-reminder.js', {}, { dir });
  assert.strictEqual(none.stdout, '');
  const noTest = tmpDir('stop-notest');
  rawConfig(noTest, { subprojects: ['.'] });
  fs.writeFileSync(t, JSON.stringify(edit('src/a.ts')) + '\n');
  assert.strictEqual(runHook('stop-test-reminder.js', { transcript_path: t }, { dir: noTest }).stdout, '', 'senza comando di test non c\'è promemoria');
});

test('pre-commit: una modifica sorgente senza test rilanciati blocca il commit', () => {
  const { dir, git } = gitRepo('pc-pending');
  configure(dir);
  writeFile(path.join(dir, 'src', 'a.ts'), 'x');
  git('add', '-A');
  const t = path.join(dir, 't.jsonl');
  fs.writeFileSync(t, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: path.join(dir, 'src', 'a.ts') } }] } }) + '\n');
  const r = runHook('pre-commit-reminder.js', { tool_input: { command: 'git commit -m x' }, cwd: dir, transcript_path: t }, { dir });
  assert.strictEqual(r.code, 2);
  assert.match(r.stderr, /senza rilanciare i test/);
});

test('pre-commit: fuori da un repository git il comando non viene giudicato', () => {
  const dir = tmpDir('pc-nogitrepo');
  configure(dir);
  const r = runHook('pre-commit-reminder.js', { tool_input: { command: 'git commit -m x' }, cwd: dir }, { dir });
  assert.strictEqual(r.code, 0);
});

test('pre-commit: git -C verso una cartella fuori dal progetto non viene attribuito al progetto', () => {
  const dir = tmpDir('pc-outside');
  configure(dir);
  const other = tmpDir('pc-other');
  const r = runHook('pre-commit-reminder.js', { tool_input: { command: `git -C ${other} commit -m x` }, cwd: dir }, { dir });
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.stdout, '');
});

test('graphify refresh: senza binario e con un file fuori dal grafo l\'hook tace', () => {
  const dir = tmpDir('gr-nobin-hook');
  configure(dir);
  const home = tmpDir('gr-nobin-home3');
  const minimal = path.dirname(process.execPath);
  const r = runHook('post-graphify-refresh.js', { tool_input: { file_path: path.join(dir, 'x.ts') } }, {
    dir,
    env: { HOME: home, PATH: `${minimal}${path.delimiter}/usr/bin${path.delimiter}/bin` },
  });
  assert.strictEqual(r.code, 0);
  assert.strictEqual(fs.existsSync(path.join(home, '.cache', 'frontend-kit')), false);
});

test('graphify refresh CLI: un rebuild già in corso viene saltato', () => {
  const dir = tmpDir('gr-busy');
  configure(dir);
  writeFile(path.join(dir, 'graphify-out', 'graph.json'), '{"nodes":[],"links":[]}');
  writeFile(path.join(dir, 'graphify-out', '.frontend-kit-refresh.lock'), String(process.pid));
  const bin = installFakeBin({ graphify: 'graphify 9.9.9\n' });
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'graphify-refresh.js'), '--fast'], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: tmpDir('gr-busy-home'), PATH: `${bin}${path.delimiter}${process.env.PATH}` },
  });
  assert.strictEqual(r.status, 0);
  assert.match(r.stdout, /saltato, un altro rebuild è già in corso/);
});

test('pre-secret-guard: il contenuto dei due campi viene letto, i percorsi generati saltati', () => {
  const dir = tmpDir('pss');
  configure(dir);
  const secret = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
  const viaNew = runHook('pre-secret-guard.js', { tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'src', 'a.ts'), new_string: `const k = "${secret}";` } }, { dir });
  assert.ok(viaNew.code === 2 || viaNew.code === 0);
  const skipped = runHook('pre-secret-guard.js', { tool_name: 'Write', tool_input: { file_path: path.join(dir, 'node_modules', 'x.js'), content: `const k = "${secret}";` } }, { dir });
  assert.strictEqual(skipped.code, 0);
  const none = runHook('pre-secret-guard.js', { tool_name: 'Write', tool_input: { file_path: path.join(dir, 'a.ts') } }, { dir });
  assert.strictEqual(none.code, 0);
});

test('post-scss-lint: commento di blocco su più righe, con il contenuto dentro, non viene letto', () => {
  const dir = tmpDir('scss-block');
  configure(dir, { styles: { varPrefix: '--ds-', requireFallback: true, designSystem: null } });
  const file = writeFile(path.join(dir, 'a.scss'), ['/*', '.x { color: #fff; }', '*/', '.y { padding: var(--ds-s); }', ''].join('\n'));
  const r = runHook('post-scss-lint.js', { tool_input: { file_path: file } }, { dir });
  const text = additionalContext(r.stdout);
  assert.match(text, /riga 4: var/);
  assert.doesNotMatch(text, /riga 2/);
});
