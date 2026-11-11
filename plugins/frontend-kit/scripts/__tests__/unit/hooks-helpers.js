// Esecuzione degli hook come processi figli, con input JSON su stdin: è così
// che li chiama la CLI, e così la copertura li conta.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const { tmpDir, writeFile } = require('./fixtures');

const SCRIPTS = path.resolve(__dirname, '..', '..');

const CONFIG = {
  framework: { name: 'angular', version: 20 },
  packageManager: 'pnpm',
  subprojects: ['.'],
  test: { runner: 'vitest', command: 'pnpm test' },
  lint: 'pnpm lint',
  build: 'pnpm build',
  i18n: { dir: 'src/assets/i18n', reference: 'it-IT' },
  styles: { varPrefix: null, requireFallback: true, designSystem: null },
  docs: { jsdoc: true, generate: null, dir: null },
  git: { forge: null, protectedBranches: { commit: ['main'], push: ['main'] } },
  graphify: { keepVersions: 3, logLines: 500 },
  generated: ['dist'],
  credentials: [],
};

function configure(dir, overrides = {}) {
  const config = { ...CONFIG, ...overrides };
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify(config));
}

// Repository git reale, con un commit iniziale su `develop`.
function gitRepo(prefix) {
  const dir = tmpDir(prefix);
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('init', '-q', '-b', 'develop');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  writeFile(path.join(dir, 'README.md'), '# x\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  return { dir, git };
}

function runHook(script, payload, { dir, env = {} } = {}) {
  const result = spawnSync(process.execPath, [path.join(SCRIPTS, script)], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...env },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

function additionalContext(stdout) {
  return JSON.parse(stdout).hookSpecificOutput.additionalContext;
}

module.exports = { configure, gitRepo, runHook, additionalContext, CONFIG };
