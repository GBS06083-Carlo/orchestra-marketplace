const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');
const { configure, gitRepo, runHook } = require('./hooks-helpers');

const SCRIPTS = path.resolve(__dirname, '..', '..');
const SYSTEM = `${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`;

function sessionEnv(dir, home) {
  const bin = installFakeBin({ curl: '', brew: '', claude: '', graphify: 'graphify 9.9.9\n' });
  return { CLAUDE_PROJECT_DIR: dir, HOME: home, PATH: `${bin}${path.delimiter}${SYSTEM}` };
}

test('session-start: un refresh già in corso non ne lancia un altro', () => {
  const { dir, git } = gitRepo('ss-running');
  configure(dir);
  git('add', '-A');
  git('commit', '-q', '-m', 'config');
  const home = tmpDir('ss-running-home');
  writeFile(path.join(home, '.cache', 'frontend-kit', 'toolchain.lock'), String(Date.now()));
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'session-start.js')], {
    input: JSON.stringify({ cwd: dir }), encoding: 'utf8', env: sessionEnv(dir, home),
  });
  assert.strictEqual(r.status, 0);
  assert.ok(JSON.parse(r.stdout).hookSpecificOutput.additionalContext.includes('frontend-kit'));
  assert.strictEqual(fs.existsSync(path.join(home, '.cache', 'frontend-kit', 'toolchain.json')), false, 'nessun refresh lanciato');
});

test('session-start: se la cache non si può creare la sessione parte lo stesso', () => {
  const { dir, git } = gitRepo('ss-nocache');
  configure(dir);
  git('add', '-A');
  git('commit', '-q', '-m', 'config');
  const home = tmpDir('ss-nocache-home');
  writeFile(path.join(home, '.cache'), 'un file, non una cartella');
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'session-start.js')], {
    input: JSON.stringify({ cwd: dir }), encoding: 'utf8', env: sessionEnv(dir, home),
  });
  assert.strictEqual(r.status, 0);
  assert.ok(JSON.parse(r.stdout).hookSpecificOutput.additionalContext.includes('frontend-kit'));
});

test('pre-commit: un sottoprogetto senza configurazione propria non viene giudicato', () => {
  const dir = tmpDir('pc-sub-noconf');
  configure(dir, { subprojects: ['apps/web'] });
  fs.mkdirSync(path.join(dir, 'apps', 'web'), { recursive: true });
  const r = runHook('pre-commit-reminder.js', { tool_input: { command: 'git commit -m x' }, cwd: path.join(dir, 'apps', 'web') }, { dir });
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.stdout, '');
});

test('behindOrigin: se il branch è sparito dal remoto il confronto non si fa', () => {
  const remote = tmpDir('gaps5-remote');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'ignore' });
  git(remote, 'init', '--bare', '-q', '-b', 'main');
  const src = tmpDir('gaps5-src');
  git(src, 'init', '-q', '-b', 'main');
  git(src, 'config', 'user.email', 't@t');
  git(src, 'config', 'user.name', 't');
  writeFile(path.join(src, 'f.txt'), 'x');
  git(src, 'add', '-A');
  git(src, 'commit', '-q', '-m', 'init');
  git(src, 'remote', 'add', 'origin', remote);
  git(src, 'push', '-q', '-u', 'origin', 'main');
  git(remote, 'update-ref', '-d', 'refs/heads/main');
  const home = tmpDir('gaps5-home');
  process.env.HOME = home;
  writeFile(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'frontend-kit@market': [{}] } }));
  writeFile(path.join(home, '.claude', 'plugins', 'known_marketplaces.json'), JSON.stringify({ market: { installLocation: src } }));
  const tc = require('../../toolchain');
  assert.strictEqual(tc.kit(true).behindOrigin, null);
});
