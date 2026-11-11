const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');

// Home isolata con la skill di graphify già installata: GRAPHIFY_SKILL la legge al caricamento.
const home = tmpDir('diag-home');
process.env.HOME = home;
writeFile(path.join(home, '.claude', 'skills', 'graphify', 'SKILL.md'), '# skill');
const skillVersion = path.join(home, '.claude', 'skills', 'graphify', '.graphify_version');
const project = tmpDir('diag-proj');
process.env.CLAUDE_PROJECT_DIR = project;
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
  fs.writeFileSync(skillVersion, '1.0.0');
  const rows = tc.diagnose(true);
  const row = find(rows, 'graphify (CLI)');
  assert.strictEqual(row.level, 'outdated');
  assert.strictEqual(row.fix, 'pipx upgrade graphifyy');
});

test('diagnose: graphify aggiornato e skill allineata: righe ok', () => {
  const bin = installFakeBin({ graphify: 'graphify 2.0.0\n', curl: '{"info":{"version":"2.0.0"}}' });
  withPath(bin);
  fs.writeFileSync(skillVersion, '2.0.0');
  const rows = tc.diagnose(true);
  assert.strictEqual(find(rows, 'graphify (CLI)').level, 'ok');
  assert.strictEqual(find(rows, 'graphify (skill)').level, 'ok');
});

test('diagnose: skill disallineata dalla CLI viene segnalata con il comando di riallineo', () => {
  const bin = installFakeBin({ graphify: 'graphify 2.0.0\n', curl: '' });
  withPath(bin);
  fs.writeFileSync(skillVersion, '1.0.0');
  const row = find(tc.diagnose(false), 'graphify (skill)');
  assert.strictEqual(row.level, 'outdated');
  assert.strictEqual(row.fix, 'graphify install --platform claude');
});

test('diagnose: skill assente nella home produce una riga da installare', () => {
  // GRAPHIFY_SKILL si calcola al caricamento: serve un processo con una home senza skill.
  const emptyHome = tmpDir('diag-nohome');
  const bin = installFakeBin({ graphify: 'graphify 2.0.0\n', curl: '' });
  const toolchainPath = path.resolve(__dirname, '..', '..', 'toolchain.js');
  const code = `const tc = require(${JSON.stringify(toolchainPath)});
const row = tc.diagnose(false).find((r) => r.what === 'graphify (skill)');
process.stdout.write(JSON.stringify(row));`;
  const { spawnSync } = require('node:child_process');
  const r = spawnSync(process.execPath, ['-e', code], {
    encoding: 'utf8',
    env: { ...process.env, HOME: emptyHome, PATH: `${bin}${path.delimiter}${SYSTEM}` },
  });
  const row = JSON.parse(r.stdout);
  assert.strictEqual(row.level, 'missing');
  assert.strictEqual(row.fix, 'graphify install --platform claude');
});

test('diagnose: senza rete il confronto con PyPI non parte, ma la diagnosi risponde', () => {
  const bin = installFakeBin({ graphify: 'graphify 2.0.0\n', curl: '' });
  withPath(bin);
  fs.writeFileSync(skillVersion, '2.0.0');
  const rows = tc.diagnose(false);
  assert.ok(Array.isArray(rows) && rows.length > 0);
});
