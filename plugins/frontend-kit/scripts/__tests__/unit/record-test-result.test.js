const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDir } = require('./fixtures');
const { configure, runHook } = require('./hooks-helpers');

const STATE = path.join('.claude', 'frontend-kit-last-test.json');

function projectDir() {
  const dir = tmpDir('record');
  configure(dir);
  return dir;
}

function run(dir, command, event = 'PostToolUse', tool = 'Bash') {
  return runHook('record-test-result.js', { hook_event_name: event, tool_name: tool, tool_input: { command } }, { dir });
}

function state(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, STATE), 'utf8'));
}

test('record-test-result: scrive passed true per un comando di test riuscito', () => {
  const dir = projectDir();
  const before = Date.now();
  assert.strictEqual(run(dir, 'pnpm test').code, 0);
  const written = state(dir);
  assert.strictEqual(written.passed, true);
  assert.strictEqual(written.partial, false);
  assert.strictEqual(written.command, 'pnpm test');
  assert.ok(written.at >= before && written.at <= Date.now());
});

test('record-test-result: scrive passed false per un comando fallito', () => {
  const dir = projectDir();
  run(dir, 'pnpm test', 'PostToolUseFailure');
  assert.strictEqual(state(dir).passed, false);
});

test('record-test-result: segna partial con argomenti in più', () => {
  const dir = projectDir();
  run(dir, 'pnpm test --test-name-pattern foo');
  assert.strictEqual(state(dir).partial, true);
});

test('record-test-result: riconosce il prefisso rtk', () => {
  const dir = projectDir();
  run(dir, 'rtk pnpm test');
  const written = state(dir);
  assert.strictEqual(written.partial, false);
  assert.strictEqual(written.command, 'pnpm test');
});

test('record-test-result: riconosce il comando riscritto da caveman shrink', () => {
  const dir = projectDir();
  run(dir, "'/usr/local/bin/caveman' shrink -- pnpm test");
  const written = state(dir);
  assert.strictEqual(written.passed, true);
  assert.strictEqual(written.partial, false);
  assert.strictEqual(written.command, 'pnpm test');
});

test('record-test-result: riconosce cd dir && comando', () => {
  const dir = projectDir();
  run(dir, 'cd packages/app && pnpm test');
  assert.strictEqual(state(dir).partial, false);
});

test('record-test-result: ignora un comando che non è un test', () => {
  const dir = projectDir();
  run(dir, 'git status');
  assert.ok(!fs.existsSync(path.join(dir, STATE)));
});

test('record-test-result: ignora un tool diverso da Bash e un evento sconosciuto', () => {
  const dir = projectDir();
  run(dir, 'pnpm test', 'PostToolUse', 'Edit');
  run(dir, 'pnpm test', 'PreToolUse');
  assert.ok(!fs.existsSync(path.join(dir, STATE)));
});

test('record-test-result: non scrive nulla senza config del kit', () => {
  const dir = tmpDir('record-bare');
  assert.strictEqual(run(dir, 'pnpm test').code, 0);
  assert.ok(!fs.existsSync(path.join(dir, STATE)));
});

test('record-test-result: non scrive se l\'input non è JSON valido', () => {
  const dir = projectDir();
  const { spawnSync } = require('node:child_process');
  const result = spawnSync(process.execPath, [path.join(__dirname, '..', '..', 'record-test-result.js')], {
    input: 'non json',
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
  });
  assert.strictEqual(result.status, 0);
  assert.ok(!fs.existsSync(path.join(dir, STATE)));
});

test('record-test-result: senza comando riconoscibile nella config non scrive', () => {
  const dir = tmpDir('record-norunner');
  configure(dir, { packageManager: null, test: { runner: null, command: null } });
  run(dir, 'pnpm test');
  assert.ok(!fs.existsSync(path.join(dir, STATE)));
});

const LCOV = path.join('.claude', 'frontend-kit-last-test.lcov');
const LCOV_TEXT = 'SF:a.js\nFNF:2\nFNH:2\nBRF:4\nBRH:3\nLF:10\nLH:9\nend_of_record\n';

function runWith(dir, extra) {
  return runHook('record-test-result.js', { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'pnpm test' }, ...extra }, { dir });
}

test('record-test-result: scrive coverage e soglia quando l\'lcov è più recente dell\'inizio del comando', () => {
  const dir = projectDir();
  configure(dir, { test: { runner: 'vitest', command: 'pnpm test', threshold: 95 } });
  fs.writeFileSync(path.join(dir, LCOV), LCOV_TEXT);
  runWith(dir, { duration_ms: 60000 });
  const written = state(dir);
  assert.deepStrictEqual(written.coverage, { lines: 90, branches: 75, functions: 100 });
  assert.strictEqual(written.threshold, 95);
});

test('record-test-result: omette coverage se l\'lcov è assente o vecchio', () => {
  const dir = projectDir();
  runWith(dir, { duration_ms: 10 });
  assert.strictEqual(state(dir).coverage, undefined);
  fs.writeFileSync(path.join(dir, LCOV), LCOV_TEXT);
  const old = new Date(Date.now() - 3600000);
  fs.utimesSync(path.join(dir, LCOV), old, old);
  runWith(dir, { duration_ms: 10 });
  assert.strictEqual(state(dir).coverage, undefined);
});

test('record-test-result: ripiega su coverage/lcov.info se manca il file del kit', () => {
  const dir = projectDir();
  fs.mkdirSync(path.join(dir, 'coverage'));
  fs.writeFileSync(path.join(dir, 'coverage', 'lcov.info'), LCOV_TEXT);
  runWith(dir, { duration_ms: 60000 });
  assert.deepStrictEqual(state(dir).coverage, { lines: 90, branches: 75, functions: 100 });
});

test('record-test-result: ignora coverage/lcov.info di una corsa precedente', () => {
  const dir = projectDir();
  fs.mkdirSync(path.join(dir, 'coverage'));
  const file = path.join(dir, 'coverage', 'lcov.info');
  fs.writeFileSync(file, LCOV_TEXT);
  const old = new Date(Date.now() - 3600000);
  fs.utimesSync(file, old, old);
  runWith(dir, { duration_ms: 10 });
  assert.strictEqual(state(dir).coverage, undefined);
});

test('record-test-result: omette coverage se l\'lcov non ha dati', () => {
  const dir = projectDir();
  fs.writeFileSync(path.join(dir, LCOV), '');
  runWith(dir, { duration_ms: 60000 });
  assert.strictEqual(state(dir).coverage, undefined);
});

test('record-test-result: ignora un comando che contiene solo il nome del runner o del comando', () => {
  const dir = projectDir();
  ['npx vitest --version', 'cat vitest.config.ts', 'git commit -m "fix pnpm test"', 'pnpm testing'].forEach((command) => {
    run(dir, command);
  });
  assert.ok(!fs.existsSync(path.join(dir, STATE)));
});

test('record-test-result: un comando di test fallito non è cancellato da un comando estraneo', () => {
  const dir = projectDir();
  run(dir, 'pnpm test', 'PostToolUseFailure');
  run(dir, 'npx vitest --version');
  assert.strictEqual(state(dir).passed, false);
});

test('record-test-result: ignora un test lanciato in background e uno interrotto', () => {
  const dir = projectDir();
  runWith(dir, { tool_input: { command: 'pnpm test', run_in_background: true } });
  assert.ok(!fs.existsSync(path.join(dir, STATE)));
  runWith(dir, { tool_response: { interrupted: true } });
  assert.ok(!fs.existsSync(path.join(dir, STATE)));
});

test('record-test-result: esce 0 con stdin null o con il file di stato che è una cartella', () => {
  const dir = projectDir();
  const { spawnSync } = require('node:child_process');
  const script = path.join(__dirname, '..', '..', 'record-test-result.js');
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir };
  assert.strictEqual(spawnSync(process.execPath, [script], { input: 'null', env }).status, 0);
  fs.mkdirSync(path.join(dir, STATE), { recursive: true });
  assert.strictEqual(run(dir, 'pnpm test').code, 0);
});

test('record-test-result: registra HEAD quando il progetto è un repository git', () => {
  const { gitRepo } = require('./hooks-helpers');
  const { dir } = gitRepo('record-head');
  configure(dir);
  const head = require('node:child_process').execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  run(dir, 'pnpm test');
  assert.strictEqual(state(dir).head, head);
});

test('record-test-result: fuori da un repository git omette head', () => {
  const dir = projectDir();
  run(dir, 'pnpm test');
  assert.strictEqual(state(dir).head, undefined);
});

test('record-test-result: at è l\'inizio del comando, non la sua fine', () => {
  const dir = projectDir();
  const before = Date.now();
  runWith(dir, { duration_ms: 60000 });
  const { at } = state(dir);
  assert.ok(at <= before - 60000 + 5000 && at >= before - 60000 - 5000);
});

test('record-test-result: ripiega su coverage/<progetto>/lcov.info, dove scrive il builder Angular', () => {
  const dir = projectDir();
  fs.mkdirSync(path.join(dir, 'coverage', 'app'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'coverage', 'app', 'lcov.info'), LCOV_TEXT);
  runWith(dir, { duration_ms: 60000 });
  assert.deepStrictEqual(state(dir).coverage, { lines: 90, branches: 75, functions: 100 });
});

test('record-test-result: ignora le sottocartelle di coverage senza lcov o con lcov vecchio', () => {
  const dir = projectDir();
  fs.mkdirSync(path.join(dir, 'coverage', 'html'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'coverage', 'app'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'coverage', 'file.txt'), 'x');
  const file = path.join(dir, 'coverage', 'app', 'lcov.info');
  fs.writeFileSync(file, LCOV_TEXT);
  const old = new Date(Date.now() - 3600000);
  fs.utimesSync(file, old, old);
  runWith(dir, { duration_ms: 10 });
  assert.strictEqual(state(dir).coverage, undefined);
});
