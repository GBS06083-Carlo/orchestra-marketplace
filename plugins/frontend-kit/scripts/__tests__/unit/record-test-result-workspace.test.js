// Dove record-test-result scrive l'esito: nella radice per un progetto singolo,
// nel sottoprogetto in cui gira il comando per un workspace multi-repo.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDir } = require('./fixtures');
const { configure, runHook } = require('./hooks-helpers');

const STATE = path.join('.claude', 'frontend-kit-last-test.json');
const LCOV_TEXT = 'SF:a.js\nFNF:2\nFNH:2\nBRF:4\nBRH:3\nLF:10\nLH:9\nend_of_record\n';

function run(dir, command, extra = {}) {
  return runHook('record-test-result.js', { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, ...extra }, { dir });
}

function state(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, STATE), 'utf8'));
}

function written(dir) {
  return fs.existsSync(path.join(dir, STATE));
}

// Radice che dichiara due sottoprogetti, ognuno con la sua configurazione.
function workspace() {
  const dir = tmpDir('record-ws');
  configure(dir, { subprojects: ['apps/web', 'libs/ui'] });
  configure(path.join(dir, 'apps', 'web'), { test: { runner: 'vitest', command: 'pnpm test', threshold: 90 } });
  configure(path.join(dir, 'libs', 'ui'), { test: { runner: 'jest', command: 'npm run test:ci' } });
  return { dir, web: path.join(dir, 'apps', 'web'), ui: path.join(dir, 'libs', 'ui') };
}

test('workspace: un comando con cd nel sottoprogetto scrive lo stato lì e non nella radice', () => {
  const { dir, web } = workspace();
  run(dir, 'cd apps/web && pnpm test');
  assert.strictEqual(state(web).passed, true);
  assert.strictEqual(written(dir), false);
});

test('workspace: il percorso del cd può essere assoluto o tra apici', () => {
  const { dir, web, ui } = workspace();
  run(dir, `cd "${web}" && pnpm test`);
  assert.strictEqual(state(web).partial, false);
  run(dir, "cd 'libs/ui' && npm run test:ci");
  assert.strictEqual(state(ui).command, 'npm run test:ci');
});

test('workspace: il comando si confronta con quello del sottoprogetto, non con quello della radice', () => {
  const { dir, ui } = workspace();
  run(dir, 'cd libs/ui && pnpm test');
  assert.strictEqual(written(ui), false);
  run(dir, 'cd libs/ui && npm run test:ci');
  assert.strictEqual(state(ui).passed, true);
});

test('workspace: senza cd conta la cartella di lavoro della sessione', () => {
  const { dir, web } = workspace();
  run(dir, 'pnpm test', { cwd: web });
  assert.strictEqual(state(web).passed, true);
  assert.strictEqual(written(dir), false);
});

test('workspace: la coverage arriva dal sottoprogetto', () => {
  const { dir, web } = workspace();
  fs.mkdirSync(path.join(web, 'coverage'), { recursive: true });
  fs.writeFileSync(path.join(web, 'coverage', 'lcov.info'), LCOV_TEXT);
  run(dir, 'cd apps/web && pnpm test', { duration_ms: 60000 });
  assert.deepStrictEqual(state(web).coverage, { lines: 90, branches: 75, functions: 100 });
  assert.strictEqual(state(web).threshold, 95, 'la soglia è fissata dal kit');
});

test('workspace: un sottoprogetto senza config propria usa la config della radice', () => {
  const { dir, web } = workspace();
  fs.rmSync(path.join(web, '.claude', 'frontend-kit.json'));
  run(dir, 'cd apps/web && pnpm test');
  assert.strictEqual(state(web).passed, true);
});

test('workspace: un percorso non dichiarato o fuori dal progetto ricade nella radice', () => {
  const { dir } = workspace();
  run(dir, 'cd altrove && pnpm test');
  assert.strictEqual(state(dir).passed, true);
  fs.rmSync(path.join(dir, STATE));
  run(dir, 'cd ../fuori && pnpm test');
  assert.strictEqual(state(dir).passed, true);
});

test('workspace: una cwd relativa o non stringa è ignorata', () => {
  const { dir } = workspace();
  run(dir, 'pnpm test', { cwd: 'apps/web' });
  assert.strictEqual(state(dir).passed, true);
  fs.rmSync(path.join(dir, STATE));
  run(dir, 'pnpm test', { cwd: 42 });
  assert.strictEqual(state(dir).passed, true);
});

test('progetto singolo: un cd o una cwd interni non spostano lo stato', () => {
  const dir = tmpDir('record-single');
  configure(dir);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  run(dir, 'cd src && pnpm test');
  assert.strictEqual(state(dir).passed, true);
  fs.rmSync(path.join(dir, STATE));
  run(dir, 'pnpm test', { cwd: path.join(dir, 'src') });
  assert.strictEqual(state(dir).passed, true);
});

test('progetto singolo: senza subprojects dichiarati lo stato va nella radice', () => {
  const dir = tmpDir('record-nosub');
  configure(dir, { subprojects: undefined });
  run(dir, 'pnpm test', { cwd: path.join(dir, 'x') });
  assert.strictEqual(state(dir).passed, true);
});

test('progetto singolo: aprire la sessione dentro il sottoprogetto scrive nel sottoprogetto', () => {
  const { web } = workspace();
  run(web, 'pnpm test');
  assert.strictEqual(state(web).passed, true);
});
