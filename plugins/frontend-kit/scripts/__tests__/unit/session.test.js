const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');
const { configure, gitRepo, CONFIG } = require('./hooks-helpers');

const SCRIPTS = path.resolve(__dirname, '..', '..');

// PATH deterministico: solo i finti del kit, node e git di sistema.
function isolatedEnv(dir) {
  const bin = installFakeBin({ curl: '', brew: '', claude: '', graphify: 'graphify 9.9.9\n' });
  return {
    CLAUDE_PROJECT_DIR: dir,
    HOME: tmpDir('session-home'),
    PATH: `${bin}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`,
  };
}

function session(dir, env) {
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'session-start.js')], {
    input: JSON.stringify({ cwd: dir }),
    encoding: 'utf8',
    env,
  });
  return { code: r.status, text: r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '' };
}

test('session-start: repository pulito, config completa: riga del progetto e nessun avviso di config', () => {
  const { dir, git } = gitRepo('ss-clean');
  configure(dir);
  git('add', '-A');
  git('commit', '-q', '-m', 'config');
  const r = session(dir, isolatedEnv(dir));
  assert.strictEqual(r.code, 0);
  assert.match(r.text, /frontend-kit \(angular 20, pnpm, jest|vitest/);
  assert.match(r.text, /- progetto: develop, pulito/);
  assert.doesNotMatch(r.text, /è incompleto/);
});

test('session-start: repository con file modificati: il conteggio compare', () => {
  const { dir, git } = gitRepo('ss-dirty');
  configure(dir);
  git('add', '-A');
  git('commit', '-q', '-m', 'config');
  writeFile(path.join(dir, 'nuovo.txt'), 'x');
  const r = session(dir, isolatedEnv(dir));
  assert.match(r.text, /1 file modificati/);
});

test('session-start: config incompleta viene segnalata con le chiavi mancanti', () => {
  const { dir } = gitRepo('ss-incomplete');
  const partial = { ...CONFIG };
  delete partial.graphify;
  configure(dir, partial);
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify(partial));
  const r = session(dir, isolatedEnv(dir));
  assert.match(r.text, /è incompleto: mancano graphify\.keepVersions, graphify\.logLines/);
});

test('session-start: config illeggibile viene segnalata', () => {
  const { dir } = gitRepo('ss-broken');
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), '{ rotto');
  const r = session(dir, isolatedEnv(dir));
  assert.match(r.text, /non si legge/);
});

test('session-start: workspace multi-repo elenca i sottoprogetti, anche se mancano', () => {
  const { dir } = gitRepo('ss-multi');
  configure(dir, { subprojects: ['apps/web', 'libs/ui'] });
  writeFile(path.join(dir, 'apps', 'web', 'x.txt'), 'x');
  const r = session(dir, isolatedEnv(dir));
  assert.match(r.text, /workspace multi-repo/);
  assert.match(r.text, /- libs\/ui: stato git non disponibile/);
});

test('session-start: cache assente lancia il refresh in background, che la scrive', () => {
  const { dir } = gitRepo('ss-cache');
  configure(dir);
  const env = isolatedEnv(dir);
  session(dir, env);
  const cacheFile = path.join(env.HOME, '.cache', 'frontend-kit', 'toolchain.json');
  // il processo staccato scrive la cache dopo un breve ritardo
  const started = Date.now();
  while (!fs.existsSync(cacheFile) && Date.now() - started < 20000) {
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 200)']);
  }
  assert.ok(fs.existsSync(cacheFile), 'cache attesa');
  const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  assert.ok(Array.isArray(cached.rows));
  assert.ok(cached.versions && 'plugin' in cached.versions);
});

test('session-start --refresh-cache: riscrive la cache e rimuove il lock', () => {
  const dir = tmpDir('ss-direct');
  configure(dir);
  const env = isolatedEnv(dir);
  const lock = path.join(env.HOME, '.cache', 'frontend-kit', 'toolchain.lock');
  writeFile(lock, String(Date.now()));
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'session-start.js'), '--refresh-cache'], { encoding: 'utf8', env });
  assert.strictEqual(r.status, 0);
  assert.strictEqual(fs.existsSync(lock), false, 'il lock va rimosso');
  assert.ok(fs.existsSync(path.join(env.HOME, '.cache', 'frontend-kit', 'toolchain.json')));
});

test('session-start: un progetto che non ignora il file di stato dei test lo segnala con il comando', () => {
  const { dir } = gitRepo('ss-ignore');
  configure(dir);
  const r = session(dir, isolatedEnv(dir));
  assert.match(r.text, /frontend-kit \(\.gitignore, file di stato\)/);
  assert.match(r.text, /frontend-kit-last-test\.json/);
});

test('session-start: un progetto che ignora il file di stato dei test non lo segnala', () => {
  const { dir } = gitRepo('ss-ignored');
  configure(dir);
  writeFile(path.join(dir, '.gitignore'), '.claude/frontend-kit-last-test.json\n.claude/frontend-kit-last-test.lcov\n');
  const r = session(dir, isolatedEnv(dir));
  assert.doesNotMatch(r.text, /frontend-kit \(\.gitignore, file di stato\)/);
});

// Cache già calcolata e ancora fresca, con le versioni della macchina isolata.
function writeCache(env, rows) {
  const plugin = JSON.parse(fs.readFileSync(path.join(SCRIPTS, '..', '.claude-plugin', 'plugin.json'), 'utf8')).version;
  writeFile(
    path.join(env.HOME, '.cache', 'frontend-kit', 'toolchain.json'),
    JSON.stringify({ at: Date.now(), versions: { plugin, graphify: '9.9.9', rtk: null }, rows }),
  );
}

function withSkill(dir, version) {
  writeFile(path.join(dir, '.claude', 'skills', 'graphify', 'SKILL.md'), '# skill');
  writeFile(path.join(dir, '.claude', 'skills', 'graphify', '.graphify_version'), version);
}

const STALE_SKILL_ROW = {
  level: 'outdated',
  what: 'graphify (skill)',
  detail: '0.9.126, disallineata dalla CLI 9.9.9',
  fix: 'graphify install --project --platform claude',
};

test('session-start: una skill riallineata dopo il calcolo della cache non viene più proposta', () => {
  const { dir } = gitRepo('ss-skill-fixed');
  configure(dir);
  withSkill(dir, '9.9.9');
  const env = isolatedEnv(dir);
  writeCache(env, [STALE_SKILL_ROW]);
  const r = session(dir, env);
  assert.doesNotMatch(r.text, /graphify \(skill\)/);
});

test('session-start: una skill ancora disallineata viene proposta anche con la cache fresca', () => {
  const { dir } = gitRepo('ss-skill-stale');
  configure(dir);
  withSkill(dir, '0.9.126');
  const env = isolatedEnv(dir);
  writeCache(env, []);
  const r = session(dir, env);
  assert.match(r.text, /graphify \(skill\) \(da aggiornare: 0\.9\.126, disallineata dalla CLI 9\.9\.9\)/);
});

test('doctor: a fine diagnosi riscrive la cache, così il banner non propone più ciò che è sistemato', () => {
  const { dir } = gitRepo('doctor-cache');
  configure(dir);
  withSkill(dir, '9.9.9');
  const env = isolatedEnv(dir);
  writeCache(env, [STALE_SKILL_ROW]);
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'doctor.js')], { encoding: 'utf8', env, cwd: dir });
  assert.strictEqual(r.status, 0);
  const cached = JSON.parse(fs.readFileSync(path.join(env.HOME, '.cache', 'frontend-kit', 'toolchain.json'), 'utf8'));
  const skill = cached.rows.find(row => row.what === 'graphify (skill)');
  assert.strictEqual(skill.level, 'ok');
});

test('doctor: una cache non scrivibile non fa fallire la diagnosi', () => {
  const { dir } = gitRepo('doctor-nocache');
  configure(dir);
  const env = isolatedEnv(dir);
  // ~/.cache è un file: la creazione della cartella della cache fallisce
  writeFile(path.join(env.HOME, '.cache'), 'non una cartella');
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'doctor.js')], { encoding: 'utf8', env, cwd: dir });
  assert.strictEqual(r.status, 0);
  assert.match(r.stdout, /Toolchain del front-end kit/);
});
