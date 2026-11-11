const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');

// Home isolata: i metadati di pipx e le skill della macchina reale non devono entrare nei test.
process.env.HOME = tmpDir('tc-home');
const project = tmpDir('tc');
process.env.CLAUDE_PROJECT_DIR = project;
installFakeBin({
  curl: '{"info":{"version":"9.9.10"}}',
  brew: '{"formulae":[{"versions":{"stable":"2.0.0"}}]}',
  claude: '',
  rtk: 'rtk 1.0.0\n',
  graphify: 'graphify 9.9.9\n',
});
const tc = require('../../toolchain');

test('isOutdated: confronto semver numerico, valori mancanti e versioni più corte', () => {
  assert.strictEqual(tc.isOutdated(null, '1.0.0'), null);
  assert.strictEqual(tc.isOutdated('1.0.0', null), null);
  assert.strictEqual(tc.isOutdated('1.2.0', '1.10.0'), true);
  assert.strictEqual(tc.isOutdated('1.10.0', '1.2.0'), false);
  assert.strictEqual(tc.isOutdated('1.2', '1.2.0'), false);
  assert.strictEqual(tc.isOutdated('1.2', '1.2.1'), true);
  assert.strictEqual(tc.isOutdated('2.0.0', '2.0.0'), false);
});

test('platformPick: stringa diretta, chiave della piattaforma, default', () => {
  assert.strictEqual(tc.platformPick('brew install x'), 'brew install x');
  assert.strictEqual(tc.platformPick({ default: 'a', win32: 'b' }, 'win32'), 'b');
  assert.strictEqual(tc.platformPick({ default: 'a', win32: 'b' }, 'darwin'), 'a');
});

test('has: un comando presente è trovato, uno inesistente no', () => {
  assert.strictEqual(tc.has('curl'), true);
  assert.strictEqual(tc.has('comando-che-non-esiste-xyz'), false);
});

test('graphify: versione installata e ultima su PyPI, con la rete', () => {
  const state = tc.graphify(true);
  assert.strictEqual(state.cli, '9.9.9');
  assert.strictEqual(state.latest, '9.9.10');
});

test('graphify: senza rete la ricerca dell\'ultima versione non parte', () => {
  const state = tc.graphify(false);
  assert.strictEqual(state.cli, '9.9.9');
  assert.strictEqual(state.latest, null);
});

test('rtk: versione installata e ultima da brew, con la rete', () => {
  const state = tc.rtkState(true);
  assert.strictEqual(state.version, '1.0.0');
  assert.strictEqual(state.latest, '2.0.0');
  const rows = tc.rtkRows(state);
  assert.ok(Array.isArray(rows) && rows.length > 0);
});

test('graphifyHookRows: senza grafo segnala da costruire, con grafo senza repository tace sugli hook', () => {
  const dir = tmpDir('tc-graph');
  process.env.CLAUDE_PROJECT_DIR = dir;
  const cfg = { subprojects: ['.'] };
  const noGraph = tc.graphifyHookRows(cfg);
  assert.strictEqual(noGraph.length, 1);
  assert.strictEqual(noGraph[0].level, 'missing');
  assert.strictEqual(noGraph[0].fix, 'graphify update .');
  writeFile(path.join(dir, 'graphify-out', 'graph.json'), '{}');
  assert.deepStrictEqual(tc.graphifyHookRows(cfg), [], 'senza .git non ci sono hook da controllare');
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('graphifyHookRows: hook mancanti in un repository con grafo, e hook presenti', () => {
  const dir = tmpDir('tc-hooks');
  process.env.CLAUDE_PROJECT_DIR = dir;
  writeFile(path.join(dir, 'graphify-out', 'graph.json'), '{}');
  writeFile(path.join(dir, '.git', 'hooks', 'post-commit'), 'x');
  const missing = tc.graphifyHookRows({ subprojects: ['.'] });
  assert.ok(missing.some((row) => row.level === 'missing' && row.fix === 'graphify hook install'));
  for (const name of ['post-checkout', 'post-merge', 'post-rewrite']) {
    writeFile(path.join(dir, '.git', 'hooks', name), '# graphify\n');
  }
  writeFile(path.join(dir, '.git', 'hooks', 'post-commit'), '# graphify\n');
  const ok = tc.graphifyHookRows({ subprojects: ['.'] });
  assert.ok(ok.some((row) => row.level === 'ok' && row.detail === 'installati'));
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('graphifyHookRows: un sottoprogetto senza grafo propone il comando nella sua cartella', () => {
  const dir = tmpDir('tc-sub');
  process.env.CLAUDE_PROJECT_DIR = dir;
  const rows = tc.graphifyHookRows({ subprojects: ['apps/web'] });
  assert.strictEqual(rows[0].fix, '(cd apps/web && graphify update .)');
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('diagnose e actionable: senza rete producono righe e le sole da sistemare', () => {
  const rows = tc.diagnose(false);
  assert.ok(Array.isArray(rows));
  const todo = tc.actionable(rows);
  assert.ok(todo.every((row) => row.level === 'missing' || row.level === 'outdated'));
});

test('companions: legge l\'elenco dei plugin dal CLI di Claude', () => {
  const rows = tc.companions();
  assert.ok(Array.isArray(rows));
});
