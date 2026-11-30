// Correzione automatica degli script dei progetti nati con una versione
// precedente del kit: sync-npm-lock fuori dai progetti npm, `npm run changelog`
// sostituito dal gestore del progetto.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');
const { configure } = require('./hooks-helpers');
const { migratePackageScripts, planPackageScripts } = require('../../lib');

const SCRIPTS = path.resolve(__dirname, '..', '..');

function project(pkg, raw) {
  const dir = tmpDir('migrate');
  writeFile(path.join(dir, 'package.json'), raw ?? `${JSON.stringify(pkg, null, 2)}\n`);
  return dir;
}

function scriptsOf(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts;
}

test('migrate: senza package.json o con JSON rotto non fa nulla', () => {
  assert.deepStrictEqual(migratePackageScripts(tmpDir('migrate-empty'), 'npm', 'progetto'), []);
  assert.deepStrictEqual(migratePackageScripts(project(null, '{ rotto'), 'npm', 'progetto'), []);
});

test('migrate: senza packageManager o senza scripts non fa nulla', () => {
  const dir = project({ scripts: { version: 'node ./scripts/sync-npm-lock.js' } });
  assert.deepStrictEqual(migratePackageScripts(dir, undefined, 'progetto'), []);
  assert.deepStrictEqual(migratePackageScripts(project({ name: 'app' }), 'npm', 'progetto'), []);
  assert.deepStrictEqual(migratePackageScripts(project({ scripts: 'x' }), 'npm', 'progetto'), []);
});

test('migrate: npm toglie sync-npm-lock dalla catena e tiene il resto', () => {
  const dir = project({ scripts: { version: 'npm run changelog && git add CHANGELOG.md && node ./scripts/sync-npm-lock.js && git add package-lock.json' } });
  const done = migratePackageScripts(dir, 'npm', 'progetto');
  assert.strictEqual(done.length, 1);
  assert.strictEqual(scriptsOf(dir).version, 'npm run changelog && git add CHANGELOG.md');
});

test('migrate: npm toglie lo script che resta vuoto e cancella il file', () => {
  const dir = project({ scripts: { postinstall: 'node scripts/sync-npm-lock.js', build: 'ng build', test: 7 } });
  writeFile(path.join(dir, 'scripts', 'sync-npm-lock.js'), '// x\n');
  const done = migratePackageScripts(dir, 'npm', 'progetto');
  assert.strictEqual(done.length, 2);
  assert.deepStrictEqual(scriptsOf(dir), { build: 'ng build', test: 7 });
  assert.strictEqual(fs.existsSync(path.join(dir, 'scripts', 'sync-npm-lock.js')), false);
});

test('migrate: un `git add package-lock.json` senza sync resta', () => {
  const dir = project({ scripts: { release: 'git add package-lock.json' } });
  assert.deepStrictEqual(migratePackageScripts(dir, 'npm', 'progetto'), []);
});

test('migrate: pnpm sostituisce npm run changelog e non tocca sync-npm-lock', () => {
  const dir = project({ scripts: { version: 'npm run changelog && git add CHANGELOG.md && node ./scripts/sync-npm-lock.js', lint: 'ng lint' } });
  writeFile(path.join(dir, 'scripts', 'sync-npm-lock.js'), '// x\n');
  const done = migratePackageScripts(dir, 'pnpm', 'app');
  assert.deepStrictEqual(done, ['app/package.json: script "version" allineato a pnpm']);
  assert.match(scriptsOf(dir).version, /^pnpm run changelog && .*sync-npm-lock\.js$/);
  assert.strictEqual(fs.existsSync(path.join(dir, 'scripts', 'sync-npm-lock.js')), true);
});

test('migrate: è idempotente e conserva indentazione e newline finale', () => {
  const raw = '{\n\t"scripts": {\n\t\t"version": "npm run changelog"\n\t}\n}\n';
  const dir = project(null, raw);
  assert.strictEqual(migratePackageScripts(dir, 'yarn', 'progetto').length, 1);
  const after = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
  assert.strictEqual(after, raw.replace('npm run changelog', 'yarn run changelog'));
  assert.deepStrictEqual(migratePackageScripts(dir, 'yarn', 'progetto'), []);
});

test('migrate: JSON senza indentazione si riscrive a 2 spazi, senza newline finale', () => {
  const dir = project(null, '{"scripts":{"version":"npm run changelog"}}');
  migratePackageScripts(dir, 'bun', 'progetto');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'), '{\n  "scripts": {\n    "version": "bun run changelog"\n  }\n}');
});

test('migrate: il file sync-npm-lock.js si cancella anche se gli script sono già a posto', () => {
  const dir = project({ scripts: { build: 'ng build' } });
  writeFile(path.join(dir, 'scripts', 'sync-npm-lock.js'), '// x\n');
  assert.strictEqual(migratePackageScripts(dir, 'npm', 'progetto').length, 1);
});

test('plan: propone le correzioni senza scrivere nulla', () => {
  const dir = project({ scripts: { version: 'npm run changelog' } });
  const before = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
  const plan = planPackageScripts(dir, 'pnpm', 'progetto');
  assert.deepStrictEqual(plan.changes, ['progetto/package.json: script "version" allineato a pnpm']);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'), before);
});

test('plan: progetto già a posto non ha piano', () => {
  assert.strictEqual(planPackageScripts(project({ scripts: { version: 'pnpm run changelog' } }), 'pnpm', 'progetto'), null);
});

function runScript(file, dir, args) {
  return spawnSync(process.execPath, [path.join(SCRIPTS, file), ...args], {
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
  });
}

test('migrate-scripts.js: status elenca senza scrivere, apply applica', () => {
  const dir = tmpDir('migrate-cli');
  configure(dir);
  writeFile(path.join(dir, 'package.json'), JSON.stringify({ scripts: { version: 'npm run changelog' } }));
  const status = JSON.parse(runScript('migrate-scripts.js', dir, ['status']).stdout);
  assert.strictEqual(status.changes.length, 1);
  assert.match(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'), /npm run changelog/);
  const applied = JSON.parse(runScript('migrate-scripts.js', dir, ['apply']).stdout);
  assert.deepStrictEqual(applied.changes, status.changes);
  assert.match(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'), /pnpm run changelog/);
  assert.deepStrictEqual(JSON.parse(runScript('migrate-scripts.js', dir, ['status']).stdout).changes, []);
});

test('migrate-scripts.js: azione sconosciuta esce con errore', () => {
  const dir = tmpDir('migrate-cli-bad');
  configure(dir);
  const r = runScript('migrate-scripts.js', dir, ['boh']);
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /Uso:/);
});

test('migrate: la sessione propone la correzione e non scrive', () => {
  const dir = tmpDir('migrate-session');
  configure(dir);
  const pkg = JSON.stringify({ name: 'app', scripts: { version: 'npm run changelog' } });
  writeFile(path.join(dir, 'package.json'), pkg);
  const bin = installFakeBin({ curl: '', brew: '', claude: '', graphify: 'graphify 9.9.9\n' });
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'session-start.js')], {
    input: JSON.stringify({ cwd: dir }),
    encoding: 'utf8',
    env: {
      CLAUDE_PROJECT_DIR: dir,
      HOME: tmpDir('migrate-home'),
      PATH: `${bin}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`,
    },
  });
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(text, /Script da allineare a pnpm: progetto\/package\.json: script "version"/);
  assert.match(text, /\/frontend-kit:doctor/);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'), pkg);
});

test('migrate-scripts.js: un sottoprogetto compare con il suo nome', () => {
  const dir = tmpDir('migrate-cli-sub');
  configure(dir, { subprojects: ['app'] });
  writeFile(path.join(dir, 'app', 'package.json'), JSON.stringify({ scripts: { version: 'npm run changelog' } }));
  const status = JSON.parse(runScript('migrate-scripts.js', dir, ['status']).stdout);
  assert.deepStrictEqual(status.changes, ['app/package.json: script "version" allineato a pnpm']);
});

test('migrate-scripts.js: senza subprojects dichiarati non c\'è nulla da correggere', () => {
  const dir = tmpDir('migrate-cli-nosub');
  configure(dir, { subprojects: undefined });
  assert.deepStrictEqual(JSON.parse(runScript('migrate-scripts.js', dir, ['status']).stdout).changes, []);
});
