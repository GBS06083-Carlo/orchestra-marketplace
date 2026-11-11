const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir, writeFile, installFakeGraphify } = require('./fixtures');
const { configure, gitRepo, runHook, additionalContext } = require('./hooks-helpers');

const SCRIPTS = path.resolve(__dirname, '..', '..');
const SYSTEM = `${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`;

test('graphify refresh: se fallisce solo il clustering, il rebuild riporta l\'errore', () => {
  const dir = tmpDir('gr-cluster');
  process.env.CLAUDE_PROJECT_DIR = dir;
  writeFile(path.join(dir, 'graphify-out', 'graph.json'), '{"nodes":[],"links":[]}');
  const bin = installFakeGraphify();
  process.env.FAKE_CLUSTER_FAIL = '1';
  try {
    const graphify = require('../../graphify');
    const result = graphify.refresh(dir, { fast: false });
    assert.strictEqual(result.ok, false);
    assert.match(result.error, /cluster boom/);
  } finally {
    delete process.env.FAKE_CLUSTER_FAIL;
  }
  void bin;
});

test('graphify pruneLog: un file senza newline finale viene troncato correttamente', () => {
  const graphify = require('../../graphify');
  const file = path.join(tmpDir('pl'), 'log.txt');
  fs.writeFileSync(file, '1\n2\n3');
  assert.strictEqual(graphify.pruneLog(2, file), 1);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '2\n3\n');
});

test('graphify targetOf: una config senza generated non impedisce di trovare il sottoprogetto', () => {
  const graphify = require('../../graphify');
  const dir = tmpDir('target-nogen');
  process.env.CLAUDE_PROJECT_DIR = dir;
  writeFile(path.join(dir, 'apps', 'web', 'src', 'a.ts'), 'x');
  writeFile(path.join(dir, 'apps', 'web', 'graphify-out', 'graph.json'), '{}');
  assert.strictEqual(graphify.targetOf(path.join(dir, 'apps', 'web', 'src', 'a.ts'), { subprojects: ['apps/web'] }), 'apps/web');
});

test('graphify-ignore: una config con generated non lista produce solo graphify-out', () => {
  const { wantedEntries } = require('../../graphify-ignore');
  assert.deepStrictEqual(wantedEntries({ generated: 'x' }), ['graphify-out/']);
});

test('graphify-refresh CLI: una config senza sottoprogetti non trova grafi da rigenerare', () => {
  const dir = tmpDir('gr-nosub');
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify({ framework: { name: 'angular', version: 20 } }));
  const bin = installFakeGraphify();
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'graphify-refresh.js')], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: tmpDir('gr-nosub-home'), PATH: `${bin}${path.delimiter}${SYSTEM}` },
  });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /Nessun grafo/);
});

test('session-start: una cache con forma sbagliata o JSON rotto viene ignorata', () => {
  const { gitRepo: repo } = { gitRepo };
  const { dir, git } = repo('ss-badcache');
  configure(dir);
  git('add', '-A');
  git('commit', '-q', '-m', 'config');
  const home = tmpDir('ss-badcache-home');
  const cacheFile = path.join(home, '.cache', 'frontend-kit', 'toolchain.json');
  const bin = require('./fixtures').installFakeBin({ curl: '', brew: '', claude: '', graphify: 'graphify 9.9.9\n' });
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: home, PATH: `${bin}${path.delimiter}${SYSTEM}` };
  writeFile(cacheFile, '{ rotto');
  const broken = spawnSync(process.execPath, [path.join(SCRIPTS, 'session-start.js')], { input: JSON.stringify({ cwd: dir }), encoding: 'utf8', env });
  assert.strictEqual(broken.status, 0);
  writeFile(cacheFile, JSON.stringify({ at: 'x', rows: 'x' }));
  const badShape = spawnSync(process.execPath, [path.join(SCRIPTS, 'session-start.js')], { input: JSON.stringify({ cwd: dir }), encoding: 'utf8', env });
  assert.strictEqual(badShape.status, 0);
});

test('pre-commit: senza cwd nel payload usa la cartella del progetto; un sottoprogetto con config ha la sua etichetta', () => {
  const dir = tmpDir('pc-label');
  configure(dir, { subprojects: ['apps/web'] });
  const sub = path.join(dir, 'apps', 'web');
  writeFile(path.join(sub, '.claude', 'frontend-kit.json'), JSON.stringify({ framework: { name: 'angular', version: 20 }, test: { command: 'pnpm test', runner: 'vitest' }, lint: 'pnpm lint', docs: { jsdoc: false } }));
  const r = runHook('pre-commit-reminder.js', { tool_input: { command: 'git commit -m x' } }, { dir });
  assert.strictEqual(r.code, 0);
  const r2 = runHook('pre-commit-reminder.js', { tool_input: { command: 'git commit -m x' }, cwd: sub }, { dir });
  assert.strictEqual(r2.code, 0);
});

test('post-edit-lint: jasmine in uno spec di un progetto Vitest viene segnalato', () => {
  const dir = tmpDir('pel-jas');
  configure(dir, { framework: { name: 'angular', version: 20 }, test: { runner: 'vitest', command: 'pnpm test' } });
  const spec = writeFile(path.join(dir, 'src', 'a.spec.ts'), 'const spy = jasmine.createSpy();\n');
  const r = runHook('post-edit-lint.js', { tool_input: { file_path: spec } }, { dir });
  assert.match(additionalContext(r.stdout), /API Jasmine/);
});

test('pre-bash-guard: rm con un bersaglio vuoto non è distruttivo', () => {
  const dir = tmpDir('pbg-empty');
  configure(dir);
  const r = runHook('pre-bash-guard.js', { tool_name: 'Bash', tool_input: { command: 'rm -rf ""' }, cwd: dir }, { dir });
  assert.strictEqual(r.code, 0);
});

test('lib: confini di isWithin, atLeast senza framework, projectOf senza sottoprogetti, pendingTests con input mancanti', () => {
  const lib = require('../../lib');
  const root = tmpDir('lib-edge');
  assert.strictEqual(lib.isWithin(root, root), true);
  assert.strictEqual(lib.atLeast(19, {}), true, 'senza versione dichiarata le regole restano attive');
  assert.strictEqual(lib.projectOf(path.join(root, 'x.ts'), {}), null);
  process.env.CLAUDE_PROJECT_DIR = root;
  writeFile(path.join(root, '.claude', 'frontend-kit.json'), JSON.stringify({ packageManager: 'pnpm', subprojects: ['.'], test: { runner: 'vitest', command: 'pnpm test' } }));
  const t = path.join(root, 't.jsonl');
  fs.writeFileSync(t, [
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit' }] } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: {} }] } }),
  ].join('\n'));
  assert.deepStrictEqual(lib.pendingTests(t), []);
});
