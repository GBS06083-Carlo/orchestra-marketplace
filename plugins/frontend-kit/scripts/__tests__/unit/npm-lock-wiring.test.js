// Avviso per il sync di package-lock.json ancora agganciato a `postinstall`:
// il controllo è un helper di lib (usato da session-start e da doctor), testato
// qui sui rami del package.json e, una volta, come processo figlio della sessione.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');
const { configure } = require('./hooks-helpers');
const { npmLockWiringNotice } = require('../../lib');

const SCRIPTS = path.resolve(__dirname, '..', '..');

function withPackageJson(content) {
  const dir = tmpDir('wiring');
  writeFile(path.join(dir, 'package.json'), typeof content === 'string' ? content : JSON.stringify(content));
  return dir;
}

test('npm-lock-wiring: senza package.json nessun avviso', () => {
  const dir = tmpDir('wiring-empty');
  assert.strictEqual(npmLockWiringNotice(dir, 'progetto'), null);
});

test('npm-lock-wiring: package.json non leggibile nessun avviso', () => {
  const dir = withPackageJson('{ non è json');
  assert.strictEqual(npmLockWiringNotice(dir, 'progetto'), null);
});

test('npm-lock-wiring: senza postinstall nessun avviso', () => {
  const dir = withPackageJson({ scripts: { version: 'node scripts/x.js' } });
  assert.strictEqual(npmLockWiringNotice(dir, 'progetto'), null);
});

test('npm-lock-wiring: postinstall senza sync-npm-lock nessun avviso', () => {
  const dir = withPackageJson({ scripts: { postinstall: 'node scripts/install-git-hooks.js' } });
  assert.strictEqual(npmLockWiringNotice(dir, 'progetto'), null);
});

test('npm-lock-wiring: sync in postinstall senza version propone la catena nuova', () => {
  const dir = withPackageJson({ scripts: { postinstall: 'node scripts/install-git-hooks.js && node scripts/sync-npm-lock.js' } });
  const notice = npmLockWiringNotice(dir, 'acceptance');
  assert.match(notice, /^acceptance\/package\.json: sync-npm-lock è in "postinstall"/);
  assert.match(notice, /"version": "node .\/scripts\/sync-npm-lock\.js && git add package-lock\.json"/);
});

test('npm-lock-wiring: la catena proposta parte dallo script version già presente', () => {
  const dir = withPackageJson({
    scripts: {
      postinstall: 'node scripts/sync-npm-lock.js',
      version: 'pnpm run changelog && git add CHANGELOG.md',
    },
  });
  const notice = npmLockWiringNotice(dir, 'progetto');
  assert.match(notice, /"version": "pnpm run changelog && git add CHANGELOG\.md && node \.\/scripts\/sync-npm-lock\.js && git add package-lock\.json"/);
});

test('npm-lock-wiring: version non stringa viene trattato come assente', () => {
  const dir = withPackageJson({ scripts: { postinstall: 'node scripts/sync-npm-lock.js', version: 7 } });
  assert.match(npmLockWiringNotice(dir, 'progetto'), /"version": "node \.\/scripts\/sync-npm-lock\.js/);
});

test('npm-lock-wiring: package.json senza scripts nessun avviso', () => {
  const dir = withPackageJson({ name: 'app' });
  assert.strictEqual(npmLockWiringNotice(dir, 'progetto'), null);
});

test('npm-lock-wiring: la sessione mostra l\'avviso nel contesto', () => {
  const dir = tmpDir('wiring-session');
  configure(dir);
  writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', scripts: { postinstall: 'node scripts/sync-npm-lock.js' } }));
  const bin = installFakeBin({ curl: '', brew: '', claude: '', graphify: 'graphify 9.9.9\n' });
  const env = {
    CLAUDE_PROJECT_DIR: dir,
    HOME: tmpDir('wiring-home'),
    PATH: `${bin}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`,
  };
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'session-start.js')], {
    input: JSON.stringify({ cwd: dir }),
    encoding: 'utf8',
    env,
  });
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(text, /progetto\/package\.json: sync-npm-lock è in "postinstall"/);
});
