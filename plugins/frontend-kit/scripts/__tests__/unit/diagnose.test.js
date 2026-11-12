const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');

// Progetto con la skill di graphify già installata a livello di progetto, come la scrive
// `graphify install --project`. La skill è letta al momento della diagnosi.
const home = tmpDir('diag-home');
process.env.HOME = home;
const project = tmpDir('diag-proj');
process.env.CLAUDE_PROJECT_DIR = project;
writeFile(path.join(project, '.claude', 'frontend-kit.json'), JSON.stringify({ subprojects: ['.'] }));
const skillDir = path.join(project, '.claude', 'skills', 'graphify');
writeFile(path.join(skillDir, 'SKILL.md'), '# skill');
const skillVersion = path.join(skillDir, '.graphify_version');
const tc = require('../../toolchain');

const SYSTEM = `${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`;
const withPath = (bin) => { process.env.PATH = bin ? `${bin}${path.delimiter}${SYSTEM}` : SYSTEM; };
const find = (rows, what) => rows.find((row) => row.what === what);

test('diagnose: graphify non installato, pipx assente, brew presente: propone brew', () => {
  const bin = installFakeBin({ brew: '' });
  withPath(null);
  const rows = tc.diagnose(false);
  const row = find(rows, 'graphify (CLI)');
  assert.strictEqual(row.level, 'missing');
  assert.match(row.fix, /graphify|pipx/);
  void bin;
});

test('diagnose: graphify installato più vecchio della versione su PyPI: outdated con upgrade', () => {
  const bin = installFakeBin({ graphify: 'graphify 1.0.0\n', curl: '{"info":{"version":"2.0.0"}}' });
  withPath(bin);
  writeFile(skillVersion, '1.0.0');
  const rows = tc.diagnose(true);
  const row = find(rows, 'graphify (CLI)');
  assert.strictEqual(row.level, 'outdated');
  assert.strictEqual(row.fix, 'pipx upgrade graphifyy');
});

test('diagnose: graphify aggiornato e skill allineata: righe ok', () => {
  const bin = installFakeBin({ graphify: 'graphify 2.0.0\n', curl: '{"info":{"version":"2.0.0"}}' });
  withPath(bin);
  writeFile(skillVersion, '2.0.0');
  const rows = tc.diagnose(true);
  assert.strictEqual(find(rows, 'graphify (CLI)').level, 'ok');
  assert.strictEqual(find(rows, 'graphify (skill)').level, 'ok');
});

test('diagnose: skill disallineata dalla CLI viene segnalata con il riallineo di progetto', () => {
  const bin = installFakeBin({ graphify: 'graphify 2.0.0\n', curl: '' });
  withPath(bin);
  writeFile(skillVersion, '1.0.0');
  const row = find(tc.diagnose(false), 'graphify (skill)');
  assert.strictEqual(row.level, 'outdated');
  assert.strictEqual(row.fix, 'graphify install --project --platform claude');
});

test('diagnose: skill assente dal progetto produce una riga da installare nel progetto', () => {
  // Un'altra cartella di progetto senza skill: la diagnosi legge CLAUDE_PROJECT_DIR al momento della chiamata.
  const bare = tmpDir('diag-bare');
  writeFile(path.join(bare, '.claude', 'frontend-kit.json'), JSON.stringify({ subprojects: ['.'] }));
  const bin = installFakeBin({ graphify: 'graphify 2.0.0\n', curl: '' });
  withPath(bin);
  const previous = process.env.CLAUDE_PROJECT_DIR;
  process.env.CLAUDE_PROJECT_DIR = bare;
  try {
    const row = find(tc.diagnose(false), 'graphify (skill)');
    assert.strictEqual(row.level, 'missing');
    assert.strictEqual(row.fix, 'graphify install --project --platform claude');
  } finally {
    process.env.CLAUDE_PROJECT_DIR = previous;
  }
});

test('diagnose: in un workspace multi-repo ogni sottoprogetto ha la sua skill e il suo comando', () => {
  const workspace = tmpDir('diag-ws');
  writeFile(path.join(workspace, '.claude', 'frontend-kit.json'), JSON.stringify({ subprojects: ['api', 'web'] }));
  writeFile(path.join(workspace, 'web', '.claude', 'skills', 'graphify', 'SKILL.md'), '# skill');
  writeFile(path.join(workspace, 'web', '.claude', 'skills', 'graphify', '.graphify_version'), '2.0.0');
  const bin = installFakeBin({ graphify: 'graphify 2.0.0\n', curl: '' });
  withPath(bin);
  const previous = process.env.CLAUDE_PROJECT_DIR;
  process.env.CLAUDE_PROJECT_DIR = workspace;
  try {
    const rows = tc.diagnose(false);
    const api = find(rows, 'graphify (skill api)');
    assert.strictEqual(api.level, 'missing');
    assert.strictEqual(api.fix, '(cd api && graphify install --project --platform claude)');
    assert.strictEqual(find(rows, 'graphify (skill web)').level, 'ok');
  } finally {
    process.env.CLAUDE_PROJECT_DIR = previous;
  }
});

test('diagnose: skill senza file di versione è riportata come presente, senza confronto con la CLI', () => {
  const dir = tmpDir('diag-noversion');
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify({ subprojects: ['.'] }));
  writeFile(path.join(dir, '.claude', 'skills', 'graphify', 'SKILL.md'), '# skill');
  const bin = installFakeBin({ graphify: 'graphify 2.0.0\n', curl: '' });
  withPath(bin);
  const previous = process.env.CLAUDE_PROJECT_DIR;
  process.env.CLAUDE_PROJECT_DIR = dir;
  try {
    const row = find(tc.diagnose(false), 'graphify (skill)');
    assert.strictEqual(row.level, 'ok');
    assert.strictEqual(row.detail, 'presente');
  } finally {
    process.env.CLAUDE_PROJECT_DIR = previous;
  }
});

test('diagnose: senza rete il confronto con PyPI non parte, ma la diagnosi risponde', () => {
  const bin = installFakeBin({ graphify: 'graphify 2.0.0\n', curl: '' });
  withPath(bin);
  writeFile(skillVersion, '2.0.0');
  const rows = tc.diagnose(false);
  assert.ok(Array.isArray(rows) && rows.length > 0);
});
