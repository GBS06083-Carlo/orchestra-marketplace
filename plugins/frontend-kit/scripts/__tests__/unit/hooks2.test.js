const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir, writeFile, installFakeGraphify } = require('./fixtures');
const { configure, runHook, additionalContext } = require('./hooks-helpers');

const SCRIPTS = path.resolve(__dirname, '..', '..');
const cli = (script, args, { dir, env = {} } = {}) => spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args], {
  cwd: dir,
  encoding: 'utf8',
  env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...env },
});

// --- pre-file-guard ---------------------------------------------------------

test('pre-file-guard: credenziali bloccate anche in lettura', () => {
  const dir = tmpDir('pfg-cred');
  configure(dir, { credentials: ['.npmrc'] });
  const r = runHook('pre-file-guard.js', { tool_name: 'Read', tool_input: { file_path: path.join(dir, '.npmrc') } }, { dir });
  assert.strictEqual(r.code, 2);
  assert.match(r.stderr, /credenziali/);
});

test('pre-file-guard: file generati bloccati in scrittura, quelli normali no', () => {
  const dir = tmpDir('pfg-gen');
  configure(dir);
  const blocked = ['dist/app.js', 'CHANGELOG.md', 'src/x.generated.ts', 'pnpm-lock.yaml'];
  for (const f of blocked) {
    const r = runHook('pre-file-guard.js', { tool_name: 'Edit', tool_input: { file_path: path.join(dir, f) } }, { dir });
    assert.strictEqual(r.code, 2, f);
    assert.match(r.stderr, /file generato/);
  }
  const ok = runHook('pre-file-guard.js', { tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'src', 'a.ts') } }, { dir });
  assert.strictEqual(ok.code, 0);
  const read = runHook('pre-file-guard.js', { tool_name: 'Read', tool_input: { file_path: path.join(dir, 'dist', 'app.js') } }, { dir });
  assert.strictEqual(read.code, 0, 'leggere un generato non è bloccato');
});

test('pre-file-guard: senza percorso non interviene', () => {
  const dir = tmpDir('pfg-empty');
  configure(dir);
  const r = runHook('pre-file-guard.js', { tool_name: 'Edit', tool_input: {} }, { dir });
  assert.strictEqual(r.code, 0);
});

// --- post-i18n-parity -------------------------------------------------------

function i18nDir(prefix, files, overrides) {
  const dir = tmpDir(prefix);
  configure(dir, overrides);
  for (const [name, content] of Object.entries(files)) {
    writeFile(path.join(dir, 'src', 'assets', 'i18n', name), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

test('i18n: file fuori dalla cartella dei locale non interviene', () => {
  const dir = i18nDir('i18n-out', { 'it-IT.json': { a: '1' } });
  const r = runHook('post-i18n-parity.js', { tool_input: { file_path: path.join(dir, 'src', 'a.json') } }, { dir });
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.stdout, '');
});

test('i18n: riferimento non dichiarato o inesistente viene segnalato', () => {
  const noRef = i18nDir('i18n-noref', { 'it-IT.json': { a: '1' } }, { i18n: { dir: 'src/assets/i18n', reference: null } });
  const a = runHook('post-i18n-parity.js', { tool_input: { file_path: path.join(noRef, 'src', 'assets', 'i18n', 'it-IT.json') } }, { dir: noRef });
  assert.match(additionalContext(a.stdout), /non è dichiarato/);
  const missing = i18nDir('i18n-missref', { 'en-US.json': { a: '1' } });
  const b = runHook('post-i18n-parity.js', { tool_input: { file_path: path.join(missing, 'src', 'assets', 'i18n', 'en-US.json') } }, { dir: missing });
  assert.match(additionalContext(b.stdout), /non esiste/);
});

test('i18n: riferimento con JSON rotto viene segnalato', () => {
  const dir = i18nDir('i18n-badref', { 'it-IT.json': '{ rotto', 'en-US.json': '{}' });
  const r = runHook('post-i18n-parity.js', { tool_input: { file_path: path.join(dir, 'src', 'assets', 'i18n', 'en-US.json') } }, { dir });
  assert.match(additionalContext(r.stdout), /JSON non valido in/);
});

test('i18n: chiavi mancanti, in più e JSON rotti negli altri locale vengono riportati', () => {
  const dir = i18nDir('i18n-diff', {
    'it-IT.json': { a: '1', b: '2' },
    'en-US.json': { a: '1', c: '3' },
    'fr-FR.json': '{ rotto',
  });
  const r = runHook('post-i18n-parity.js', { tool_input: { file_path: path.join(dir, 'src', 'assets', 'i18n', 'it-IT.json') } }, { dir });
  const text = additionalContext(r.stdout);
  assert.match(text, /en-US\.json: 1 chiavi mancanti.*1 in più/s);
  assert.match(text, /fr-FR\.json: JSON non valido/);
});

// --- post-scss-lint ---------------------------------------------------------

function scss(prefix, content) {
  const dir = tmpDir(prefix);
  configure(dir, { styles: { varPrefix: '--ds-', requireFallback: true, designSystem: null } });
  const file = writeFile(path.join(dir, 'src', 'a.scss'), content);
  return { dir, file };
}

test('scss: var senza fallback e hex hardcoded vengono segnalati, i commenti no', () => {
  const { dir, file } = scss('scss-warn', [
    '.x { padding: var(--ds-spacing); }',
    '.y { color: #fff; }',
    '// .z { color: #000; }',
    '/* .w { color: #111; } */',
    '$tokenColor: #abc;',
    '--local: #def;',
    '',
  ].join('\n'));
  const r = runHook('post-scss-lint.js', { tool_input: { file_path: file } }, { dir });
  const text = additionalContext(r.stdout);
  assert.match(text, /riga 1: var\(--ds-\*\) senza fallback/);
  assert.match(text, /riga 2: .*hex/);
  assert.doesNotMatch(text, /riga 3|riga 4|riga 5|riga 6/);
});

test('scss: un file pulito non produce output', () => {
  const { dir, file } = scss('scss-clean', '.x { padding: var(--ds-spacing, 2rem); }\n');
  const r = runHook('post-scss-lint.js', { tool_input: { file_path: file } }, { dir });
  assert.strictEqual(r.stdout, '');
});

test('scss: un file non .scss non interviene', () => {
  const { dir, file } = scss('scss-ts', 'const c = "#fff";\n');
  const r = runHook('post-scss-lint.js', { tool_input: { file_path: file.replace('.scss', '.ts') } }, { dir });
  assert.strictEqual(r.stdout, '');
});

// --- graphify-refresh (CLI) -------------------------------------------------

test('graphify-refresh: senza binario, a mano dice perché, in hook tace', () => {
  const dir = tmpDir('gr-nobin');
  configure(dir);
  const minimalPath = path.dirname(process.execPath);
  const manual = cli('graphify-refresh.js', [], { dir, env: { PATH: minimalPath, HOME: tmpDir('gr-nobin-home') } });
  assert.strictEqual(manual.status, 1);
  assert.match(manual.stderr, /non è installata/);
  const hook = cli('graphify-refresh.js', ['--fast'], { dir, env: { PATH: minimalPath, HOME: tmpDir('gr-nobin-home2') } });
  assert.strictEqual(hook.status, 0);
});

test('graphify-refresh: senza grafo, a mano dice come costruirlo', () => {
  const dir = tmpDir('gr-nograph');
  configure(dir);
  const bin = installFakeGraphify();
  const env = { PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: tmpDir('gr-nograph-home') };
  const manual = cli('graphify-refresh.js', [], { dir, env });
  assert.strictEqual(manual.status, 1);
  assert.match(manual.stderr, /Nessun grafo/);
  assert.strictEqual(cli('graphify-refresh.js', ['--fast'], { dir, env }).status, 0);
});

test('graphify-refresh: giro completo, con potatura riportata, e --fast nominando un progetto', () => {
  const dir = tmpDir('gr-full');
  configure(dir);
  writeFile(path.join(dir, 'src', 'a.ts'), 'x');
  writeFile(path.join(dir, 'graphify-out', 'graph.json'), '{"nodes":[],"links":[]}');
  const bin = installFakeGraphify();
  const env = { PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: tmpDir('gr-full-home') };
  const full = cli('graphify-refresh.js', [], { dir, env });
  assert.strictEqual(full.status, 0);
  assert.match(full.stdout, /aggiornato, 1 nodi estranei rimossi/);
  const fast = cli('graphify-refresh.js', ['--fast', '.'], { dir, env });
  assert.strictEqual(fast.status, 0);
  assert.match(fast.stdout, /solo estrazione/);
});

test('graphify-refresh: un errore di graphify fa uscire 1 con FALLITO', () => {
  const dir = tmpDir('gr-fail');
  configure(dir);
  writeFile(path.join(dir, 'graphify-out', 'graph.json'), '{"nodes":[],"links":[]}');
  const bin = installFakeGraphify();
  const env = { PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: tmpDir('gr-fail-home'), FAKE_GRAPHIFY_FAIL: '1' };
  const r = cli('graphify-refresh.js', [], { dir, env });
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /FALLITO/);
});

// --- graphify-ignore (CLI) --------------------------------------------------

test('graphify-ignore CLI: crea, poi dice che è completo, poi integra le voci mancanti', () => {
  const dir = tmpDir('gi-cli');
  configure(dir, { generated: ['dist'] });
  const first = cli('graphify-ignore.js', [], { dir });
  assert.match(first.stdout, /creato con 2 voci/);
  const second = cli('graphify-ignore.js', [], { dir });
  assert.match(second.stdout, /già completo/);
  fs.writeFileSync(path.join(dir, '.graphifyignore'), 'build/\n');
  const third = cli('graphify-ignore.js', [], { dir });
  assert.match(third.stdout, /integrato: aggiunte dist\/, graphify-out\//);
  assert.match(fs.readFileSync(path.join(dir, '.graphifyignore'), 'utf8'), /^build\/\n/);
});
