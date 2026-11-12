// Helper per i test degli hook: ogni test costruisce il proprio progetto
// temporaneo, così non dipende da chi lo precede.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const { tmpDir, writeFile } = require('./fixtures');
const { runHook } = require('./hooks-helpers');

// Config completa: tutte le chiavi richieste, come le lascia frontend-kit:init.
const COMPLETE = {
  framework: { name: 'angular', version: null },
  packageManager: 'pnpm',
  subprojects: ['.'],
  test: { runner: 'jest', command: 'pnpm test' },
  lint: 'pnpm lint',
  build: 'pnpm build',
  i18n: { dir: null, reference: null },
  styles: { varPrefix: null, requireFallback: true, designSystem: null },
  docs: { jsdoc: true, generate: null, dir: null },
  git: { forge: null, protectedBranches: { commit: ['main', 'master'], push: ['main', 'master'] } },
  graphify: { keepVersions: 3, logLines: 2000 },
  generated: ['dist', 'node_modules'],
  credentials: [],
};

function deepMerge(base, override) {
  const out = { ...base };
  Object.keys(override).forEach((key) => {
    const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
    out[key] = isObject(base[key]) && isObject(override[key]) ? deepMerge(base[key], override[key]) : override[key];
  });
  return out;
}

// Progetto con la config indicata. `raw` la scrive così com'è, senza completarla.
function project(config = {}, { raw = false } = {}) {
  const dir = tmpDir('suite');
  const final = raw ? config : deepMerge(COMPLETE, config);
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify(final));
  return dir;
}

// Payload di un Write con il file già scritto su disco.
function writeTo(dir, rel, content) {
  const file = writeFile(path.join(dir, rel), content);
  return { tool_name: 'Write', tool_input: { file_path: file, content } };
}

const bash = (dir, command, extra = {}) => ({ tool_name: 'Bash', tool_input: { command, ...extra }, cwd: dir });

// Transcript di sessione: la sequenza di tool_use che `pendingTests` legge.
function transcriptOf(dir, ...calls) {
  const file = path.join(dir, `.transcript-${Math.random().toString(36).slice(2)}.jsonl`);
  const lines = calls.map((call) => JSON.stringify({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: call.name, input: call.input }] },
  }));
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  return file;
}

const edited = (dir, rel) => ({ name: 'Edit', input: { file_path: path.join(dir, rel) } });
const ran = (command) => ({ name: 'Bash', input: { command } });

function run(dir, hook, input) {
  return runHook(hook, { cwd: dir, ...input }, { dir });
}

function assertBlocks(dir, hook, input, fragment) {
  const r = run(dir, hook, input);
  assert.strictEqual(r.code, 2, `atteso blocco, ottenuto code=${r.code} out=${r.stdout.trim()}`);
  assert.ok(r.stderr.includes(fragment), `atteso "${fragment}" in stderr: ${r.stderr.trim()}`);
}

function assertAllows(dir, hook, input) {
  const r = run(dir, hook, input);
  assert.strictEqual(r.code, 0, `atteso nessun blocco, ottenuto code=${r.code} err=${r.stderr.trim()}`);
  assert.ok(!r.stdout.includes('additionalContext'), `nessun intervento atteso: ${r.stdout.trim()}`);
}

function assertWarns(dir, hook, input, fragment) {
  const r = run(dir, hook, input);
  assert.strictEqual(r.code, 0, `atteso avviso, ottenuto code=${r.code}`);
  assert.ok(r.stdout.includes(fragment), `atteso "${fragment}" nell'output: ${r.stdout.trim()}`);
}

function assertSilent(dir, hook, input) {
  const r = run(dir, hook, input);
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.stdout.trim(), '', `nessun output atteso: ${r.stdout.trim()}`);
}

module.exports = { project, writeTo, bash, transcriptOf, edited, ran, run, assertBlocks, assertAllows, assertWarns, assertSilent };
