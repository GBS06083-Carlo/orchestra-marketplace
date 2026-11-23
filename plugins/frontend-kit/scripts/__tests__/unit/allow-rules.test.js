const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir, writeFile } = require('./fixtures');

const allowRules = require('../../allow-rules');

const SCRIPT = path.join(__dirname, '..', '..', 'allow-rules.js');

function settingsOf(dir) {
  return JSON.parse(fs.readFileSync(allowRules.settingsPath(dir), 'utf8'));
}

function missingIn(dir, ids) {
  return allowRules.status(dir).filter((group) => ids.includes(group.id)).flatMap((group) => group.missing);
}

test('status su un progetto senza settings.json propone tutti i gruppi con le loro regole', () => {
  const dir = tmpDir('allow-empty');
  const groups = allowRules.groups();
  const status = allowRules.status(dir);
  const ids = status.map((group) => group.id);
  assert.ok(ids.includes('tools'));
  assert.ok(ids.includes('graphify'));
  status.forEach((group) => {
    assert.strictEqual(group.label, groups[group.id].label);
    assert.deepStrictEqual(group.missing, groups[group.id].rules);
  });
});

test('apply aggiunge le regole, conserva gli hook e le altre chiavi del settings.json', () => {
  const dir = tmpDir('allow-merge');
  const hooks = { PreToolUse: [{ matcher: 'Bash|Grep', hooks: [{ type: 'command', command: 'graphify hook-guard search' }] }] };
  writeFile(allowRules.settingsPath(dir), JSON.stringify({ hooks, permissions: { defaultMode: 'auto', allow: ['Bash(ls)'] } }));

  const result = allowRules.apply(dir, ['tools']);

  assert.deepStrictEqual(result.added, ['Bash(pipx upgrade graphifyy)', 'Bash(brew upgrade rtk)']);
  const settings = settingsOf(dir);
  assert.deepStrictEqual(settings.hooks, hooks);
  assert.strictEqual(settings.permissions.defaultMode, 'auto');
  assert.deepStrictEqual(settings.permissions.allow, ['Bash(ls)', 'Bash(pipx upgrade graphifyy)', 'Bash(brew upgrade rtk)']);
});

test('apply è idempotente: una seconda chiamata non duplica né riscrive il file', () => {
  const dir = tmpDir('allow-idem');
  allowRules.apply(dir, ['tools', 'graphify']);
  const before = fs.readFileSync(allowRules.settingsPath(dir), 'utf8');

  const again = allowRules.apply(dir, ['tools', 'graphify']);

  assert.deepStrictEqual(again.added, []);
  assert.strictEqual(fs.readFileSync(allowRules.settingsPath(dir), 'utf8'), before);
  assert.deepStrictEqual(missingIn(dir, ['tools', 'graphify']), []);
});

test('apply di più gruppi non duplica una regola presente in due gruppi', () => {
  const dir = tmpDir('allow-dedup');
  const result = allowRules.apply(dir, ['tools', 'tools']);
  assert.strictEqual(new Set(result.added).size, result.added.length);
  assert.strictEqual(settingsOf(dir).permissions.allow.length, result.added.length);
});

test('status considera mancanti solo le regole non ancora presenti', () => {
  const dir = tmpDir('allow-partial');
  allowRules.apply(dir, ['tools']);
  const graphify = allowRules.status(dir).find((group) => group.id === 'graphify');
  assert.deepStrictEqual(graphify.missing, allowRules.groups().graphify.rules);
  assert.deepStrictEqual(allowRules.status(dir).find((group) => group.id === 'tools').missing, []);
});

test('apply rifiuta un gruppo sconosciuto senza creare il file', () => {
  const dir = tmpDir('allow-unknown');
  assert.throws(() => allowRules.apply(dir, ['tools', 'inventato']), /gruppi sconosciuti: inventato/);
  assert.strictEqual(fs.existsSync(allowRules.settingsPath(dir)), false);
});

test('un settings.json non leggibile blocca la scrittura invece di sovrascriverlo', () => {
  const dir = tmpDir('allow-broken');
  writeFile(allowRules.settingsPath(dir), '{ non è JSON');
  assert.throws(() => allowRules.apply(dir, ['tools']), SyntaxError);
  assert.strictEqual(fs.readFileSync(allowRules.settingsPath(dir), 'utf8'), '{ non è JSON');
});

test('un settings.json che non è un oggetto viene rifiutato', () => {
  const dir = tmpDir('allow-array');
  writeFile(allowRules.settingsPath(dir), '[1, 2]');
  assert.throws(() => allowRules.status(dir), /non è un oggetto JSON/);
});

test('un campo permissions che non è un oggetto viene rifiutato', () => {
  const dir = tmpDir('allow-perm');
  writeFile(allowRules.settingsPath(dir), JSON.stringify({ permissions: ['x'] }));
  assert.throws(() => allowRules.apply(dir, ['tools']), /"permissions" non è un oggetto/);
});

test('un campo allow che non è una lista viene trattato come vuoto', () => {
  const dir = tmpDir('allow-notlist');
  writeFile(allowRules.settingsPath(dir), JSON.stringify({ permissions: { allow: 'Bash(ls)' } }));
  assert.strictEqual(allowRules.status(dir).find((group) => group.id === 'tools').missing.length, 2);
});

test('la CLI status stampa JSON e apply scrive nel progetto indicato da CLAUDE_PROJECT_DIR', () => {
  const dir = tmpDir('allow-cli');
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir };

  const status = spawnSync(process.execPath, [SCRIPT, 'status'], { env, encoding: 'utf8' });
  assert.strictEqual(status.status, 0);
  assert.ok(JSON.parse(status.stdout).some((group) => group.id === 'tools'));

  const apply = spawnSync(process.execPath, [SCRIPT, 'apply', 'tools'], { env, encoding: 'utf8' });
  assert.strictEqual(apply.status, 0);
  assert.deepStrictEqual(JSON.parse(apply.stdout).added, ['Bash(pipx upgrade graphifyy)', 'Bash(brew upgrade rtk)']);
  assert.deepStrictEqual(settingsOf(dir).permissions.allow, ['Bash(pipx upgrade graphifyy)', 'Bash(brew upgrade rtk)']);
});

test('la CLI rifiuta comandi senza argomenti validi con uscita 1', () => {
  const dir = tmpDir('allow-cli-bad');
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir };

  const usage = spawnSync(process.execPath, [SCRIPT], { env, encoding: 'utf8' });
  assert.strictEqual(usage.status, 1);
  assert.match(usage.stderr, /Uso:/);

  const unknown = spawnSync(process.execPath, [SCRIPT, 'apply', 'nope'], { env, encoding: 'utf8' });
  assert.strictEqual(unknown.status, 1);
  assert.match(unknown.stderr, /gruppi sconosciuti: nope/);
});
