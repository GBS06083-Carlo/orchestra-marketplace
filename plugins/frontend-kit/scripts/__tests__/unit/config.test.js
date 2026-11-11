// Configurazione del progetto: normalizzazione dei campi e dei preset, politica
// dei branch protetti, valori fissati dal kit, forge ammessi, senza config.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { tmpDir, writeFile } = require('./fixtures');
const { project, bash, assertBlocks, assertAllows } = require('./suite-helpers');
const { branchPolicy, configStatus, normalize, KIT_FIXED, projectOf } = require('../../lib');

const BASH_GUARD = 'pre-bash-guard.js';

// --- politica dei branch protetti ---------------------------------------------------

[
  ['array: vale per commit e push', ['main'], { commit: ['main'], push: ['main'] }],
  ['oggetto completo', { commit: ['a'], push: ['b'] }, { commit: ['a'], push: ['b'] }],
  ['oggetto parziale', { commit: ['a'] }, { commit: ['a'], push: [] }],
  ['oggetto vuoto', {}, { commit: [], push: [] }],
  ['stringa', 'main', { commit: [], push: [] }],
  ['null', null, { commit: [], push: [] }],
].forEach(([label, input, expected]) => {
  test(`branchPolicy: ${label}`, () => {
    assert.deepStrictEqual(branchPolicy(input), expected);
  });
});

test('nessun default: senza protectedBranches dichiarati nessun branch è protetto', () => {
  const empty = tmpDir('no-default');
  const { config } = require('../../lib');
  const previous = process.env.CLAUDE_PROJECT_DIR;
  process.env.CLAUDE_PROJECT_DIR = empty;
  try {
    assert.strictEqual(branchPolicy(config(empty).git?.protectedBranches).commit.length, 0);
  } finally {
    process.env.CLAUDE_PROJECT_DIR = previous;
  }
});

test('valori fissati dal kit: soglia 95 e attribuzione AI vietata', () => {
  assert.strictEqual(KIT_FIXED.test.threshold, 95);
  assert.strictEqual(KIT_FIXED.git.noAiAttribution, true);
});

// --- normalizzazione -------------------------------------------------------------

[
  ['angular-jest', 'angular', 'jest'],
  ['angular-vitest', 'angular', 'vitest'],
  ['react-vitest', 'react', 'vitest'],
].forEach(([preset, name, runner]) => {
  test(`normalize("${preset}") → ${name} + ${runner}`, () => {
    const out = normalize({ preset });
    assert.strictEqual(out.framework.name, name);
    assert.strictEqual(out.test.runner, runner);
    assert.strictEqual(out.preset, undefined);
  });
});

test('normalize: version scritta come stringa diventa intero', () => {
  assert.strictEqual(normalize({ framework: { name: 'angular', version: '20' } }).framework.version, 20);
});

test('normalize: version assente resta null, non viene inventata', () => {
  assert.strictEqual(normalize({ framework: { name: 'angular' } }).framework.version, null);
});

// --- forge ammessi ----------------------------------------------------------------

[
  ['github ammesso', { forge: 'github' }, false],
  ['gitlab ammesso', { forge: 'gitlab' }, false],
  ['null ammesso (non è un forge)', { forge: null }, false],
  ['valore fuori insieme non ammesso', { forge: 'bitbucket' }, true],
  ['chiave assente da chiedere', {}, true],
].forEach(([label, git, shouldBeMissing]) => {
  test(`git.forge: ${label}`, () => {
    const dir = tmpDir('forge');
    writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify({ git }));
    assert.strictEqual(configStatus(dir).missing.includes('git.forge'), shouldBeMissing);
  });
});

// --- progetti annidati --------------------------------------------------------------

test('projectOf: sottoprogetto annidato riconosciuto', () => {
  const dir = tmpDir('nested');
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.strictEqual(projectOf(path.join(dir, 'apps', 'web', 'src', 'a.ts'), { subprojects: ['apps/web', 'libs/ui'] }), 'apps/web');
});

test('projectOf: file fuori da ogni sottoprogetto', () => {
  const dir = tmpDir('nested-out');
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.strictEqual(projectOf(path.join(dir, 'altro', 'a.ts'), { subprojects: ['apps/web', 'libs/ui'] }), null);
});

// --- senza config --------------------------------------------------------------------

test('senza config: il kit è spento, npm permesso', () => {
  const dir = tmpDir('no-config');
  assertAllows(dir, BASH_GUARD, bash(dir, 'npm install'));
});

test('senza config: il kit è spento, pnpm permesso', () => {
  const dir = tmpDir('no-config');
  assertAllows(dir, BASH_GUARD, bash(dir, 'pnpm install'));
});

test('senza config: il comando distruttivo resta bloccato', () => {
  const dir = tmpDir('no-config');
  assertBlocks(dir, BASH_GUARD, bash(dir, 'rm -rf /'), 'distruttivo');
});

// --- graphify-ignore dalla config -------------------------------------------------

test('graphify-ignore: voci dalla config, normalizzate e con graphify-out', () => {
  const { wantedEntries } = require('../../graphify-ignore');
  assert.deepStrictEqual(wantedEntries({ generated: ['dist', '/coverage/', './node_modules'] }), ['dist/', 'coverage/', 'node_modules/', 'graphify-out/']);
});

test('graphify-ignore: file nuovo con tutte le voci', () => {
  const { mergeIgnore } = require('../../graphify-ignore');
  const created = mergeIgnore(null, ['dist/', 'graphify-out/']);
  assert.ok(created.text.includes('dist/\n') && created.text.includes('graphify-out/\n'));
  assert.strictEqual(created.added.length, 2);
});

test('graphify-ignore: aggiunge solo le mancanti e conserva le righe dell\'utente', () => {
  const { mergeIgnore } = require('../../graphify-ignore');
  const merged = mergeIgnore('# miei\nbuild/\n/dist\n', ['dist/', 'graphify-out/']);
  assert.deepStrictEqual(merged.added, ['graphify-out/']);
  assert.ok(merged.text.startsWith('# miei\nbuild/\n/dist\n'));
});

test('graphify-ignore: idempotente su un file già completo', () => {
  const { mergeIgnore } = require('../../graphify-ignore');
  const merged = mergeIgnore('# miei\nbuild/\n/dist\n', ['dist/', 'graphify-out/']);
  const again = mergeIgnore(merged.text, ['dist/', 'graphify-out/']);
  assert.strictEqual(again.added.length, 0);
  assert.strictEqual(again.text, merged.text);
});

void writeFile;
void os;
void fs;
void project;
