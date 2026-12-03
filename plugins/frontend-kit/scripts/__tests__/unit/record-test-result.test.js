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
