const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');
const { configure, runHook, additionalContext } = require('./hooks-helpers');

const SCRIPTS = path.resolve(__dirname, '..', '..');
const SYSTEM = `${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`;

test('pre-secret-guard: un segreto senza percorso viene comunque bloccato, indicato come "il file"', () => {
  const dir = tmpDir('pss-nopath');
  configure(dir);
  const secret = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
  const r = runHook('pre-secret-guard.js', { tool_name: 'Write', tool_input: { content: `k = "${secret}"` } }, { dir });
  assert.strictEqual(r.code, 2);
  assert.match(r.stderr, /per il file/);
});

test('post-edit-lint: if senza graffe, isDevMode fuori da if, allowSignalWrites con major diversa', () => {
  const dir = tmpDir('pel');
  configure(dir, { framework: { name: 'angular', version: 20 }, test: { runner: 'vitest', command: 'pnpm test' } });
  const ts = writeFile(path.join(dir, 'src', 'a.ts'), [
    'if (x) return 1;',
    'const d = isDevMode();',
    'effect(() => s.set(1), { allowSignalWrites: true });',
    '',
  ].join('\n'));
  const r = runHook('post-edit-lint.js', { tool_input: { file_path: ts } }, { dir });
  const text = additionalContext(r.stdout);
  assert.match(text, /if\/else senza graffe/);
  assert.match(text, /isDevMode\(\) va usato solo/);
  assert.match(text, /allowSignalWrites è vietato/);

  const old = tmpDir('pel-old');
  configure(old, { framework: { name: 'angular', version: 18 }, test: { runner: 'vitest', command: 'pnpm test' } });
  const tsOld = writeFile(path.join(old, 'src', 'a.ts'), 'effect(() => s.set(1), { allowSignalWrites: true });\n');
  assert.strictEqual(runHook('post-edit-lint.js', { tool_input: { file_path: tsOld } }, { dir: old }).stdout, '', 'legittimo fino alla 18');
});

test('pre-bash-guard: rm -rf senza bersaglio non è un rm distruttivo', () => {
  const dir = tmpDir('pbg-rm');
  configure(dir);
  const r = runHook('pre-bash-guard.js', { tool_name: 'Bash', tool_input: { command: 'rm -rf' }, cwd: dir }, { dir });
  assert.strictEqual(r.code, 0);
});

test('hook: stdin non valido viene trattato come input vuoto, senza crash', () => {
  const dir = tmpDir('stdin-bad');
  configure(dir);
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'pre-bash-guard.js')], { input: '{ non json', encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
  assert.strictEqual(r.status, 0);
});

test('graphify: senza binario, il refresh riporta che graphify non è installata', () => {
  const dir = tmpDir('gr-nobin-api');
  configure(dir);
  writeFile(path.join(dir, 'graphify-out', 'graph.json'), '{}');
  const code = `const g = require(${JSON.stringify(path.join(SCRIPTS, 'graphify.js'))});
process.stdout.write(JSON.stringify(g.refresh(${JSON.stringify(dir)}, { fast: true })));`;
  const r = spawnSync(process.execPath, ['-e', code], {
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: tmpDir('gr-nobin-api-home'), PATH: SYSTEM },
  });
  assert.deepStrictEqual(JSON.parse(r.stdout), { ok: false, pruned: 0, error: 'graphify non è installata' });
});

test('graphify: se il lock non si può scrivere il rebuild non parte e si restituisce null', () => {
  const dir = tmpDir('gr-lock');
  process.env.CLAUDE_PROJECT_DIR = dir;
  // graphify-out come file: il lock non può essere creato dentro
  writeFile(path.join(dir, 'graphify-out'), 'non una cartella');
  installFakeBin({ graphify: 'graphify 9.9.9\n' });
  const graphify = require(path.join(SCRIPTS, 'graphify.js'));
  assert.strictEqual(graphify.refresh(dir, { fast: true }), null);
});

test('toolchain: un JSON non valido da PyPI non produce una versione', () => {
  const home = tmpDir('tc-badpypi');
  const bin = installFakeBin({ curl: 'non json', graphify: 'graphify 9.9.9\n' });
  const code = `const tc = require(${JSON.stringify(path.join(SCRIPTS, 'toolchain.js'))});
process.stdout.write(JSON.stringify(tc.graphify(true)));`;
  const r = spawnSync(process.execPath, ['-e', code], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, PATH: `${bin}${path.delimiter}${SYSTEM}` },
  });
  assert.strictEqual(JSON.parse(r.stdout).latest, null);
});

test('graphify-ignore: un file esistente senza newline finale viene integrato correttamente', () => {
  const { mergeIgnore } = require(path.join(SCRIPTS, 'graphify-ignore.js'));
  const r = mergeIgnore('build/', ['dist/']);
  assert.strictEqual(r.text, 'build/\ndist/\n');
  assert.deepStrictEqual(mergeIgnore('', ['dist/']).added, ['dist/']);
});
