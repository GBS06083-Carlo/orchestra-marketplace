const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');
const { configure, gitRepo, runHook } = require('./hooks-helpers');

const SCRIPTS = path.resolve(__dirname, '..', '..');

test('graphify-refresh CLI: grafo senza nodi estranei non riporta potature, un sottoprogetto nominato si usa', () => {
  const dir = tmpDir('gr-clean');
  configure(dir, { subprojects: ['apps/web'] });
  writeFile(path.join(dir, 'apps', 'web', 'src', 'a.ts'), 'x');
  writeFile(path.join(dir, 'apps', 'web', 'graphify-out', 'graph.json'), '{"nodes":[],"links":[]}');
  const bin = installFakeBin({ graphify: 'graphify 9.9.9\n' });
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'graphify-refresh.js'), 'apps/web'], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: tmpDir('gr-clean-home'), PATH: `${bin}${path.delimiter}${process.env.PATH}` },
  });
  assert.strictEqual(r.status, 0);
  assert.match(r.stdout, /apps\/web: aggiornato\n?$/m);
  assert.doesNotMatch(r.stdout, /nodi estranei/);
});

test('pre-commit: un commit fuori dal progetto non viene giudicato', () => {
  const dir = tmpDir('pc-outcwd');
  configure(dir);
  const elsewhere = tmpDir('pc-elsewhere');
  const r = runHook('pre-commit-reminder.js', { tool_input: { command: 'git commit -m x' }, cwd: elsewhere }, { dir });
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.stdout, '');
});

test('pre-commit: config senza i18n e senza docs non produce promemoria su quelle aree', () => {
  const { dir, git } = gitRepo('pc-noi18n');
  const config = {
    framework: { name: 'angular', version: 20 }, packageManager: 'pnpm', subprojects: ['.'],
    test: { runner: 'vitest', command: 'pnpm test' }, lint: 'pnpm lint', build: 'pnpm build',
    git: { forge: null, protectedBranches: { commit: ['main'], push: ['main'] } },
    graphify: { keepVersions: 3, logLines: 500 }, generated: [], credentials: [],
  };
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify(config));
  writeFile(path.join(dir, 'src', 'a.ts'), 'x');
  writeFile(path.join(dir, 'src', 'assets', 'i18n', 'it-IT.json'), '{}');
  git('add', '-A');
  const r = runHook('pre-commit-reminder.js', { tool_input: { command: 'git commit -m x' }, cwd: dir }, { dir });
  assert.strictEqual(r.code, 0);
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(text, /Codice senza spec/);
  assert.doesNotMatch(text, /File i18n|JSDoc/);
});
