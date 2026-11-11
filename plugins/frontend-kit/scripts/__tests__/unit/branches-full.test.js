// Rami rimasti scoperti dalle altre suite: confini di isWithin e atLeast, config
// senza sottoprogetti, commit senza cwd o con l'indice corrotto, impostazioni
// globali e registro dei plugin senza certe chiavi, forge senza host.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');
const { project, run, assertBlocks, assertAllows, assertSilent, transcriptOf, edited } = require('./suite-helpers');

const SCRIPTS = path.resolve(__dirname, '..', '..');
const SYSTEM = `${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`;
const PRE_COMMIT = 'pre-commit-reminder.js';
const STOP = 'stop-test-reminder.js';

const lib = require('../../lib');
const toolchain = require('../../toolchain');

// Esegue una funzione in un processo a sé, con HOME e PATH controllati: i moduli
// leggono HOME al caricamento, quindi serve un processo nuovo per ogni home.
function inFreshProcess(code, { home, bin }) {
  const r = spawnSync(process.execPath, ['-e', `const t = require(${JSON.stringify(path.join(SCRIPTS, 'toolchain.js'))}); process.stdout.write(JSON.stringify((${code})(t)));`], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, PATH: `${bin}${path.delimiter}${SYSTEM}` },
  });
  return JSON.parse(r.stdout);
}

// --- lib -----------------------------------------------------------------------------

test('exitUnlessConfigured: senza config l\'hook esce in silenzio', () => {
  const dir = tmpDir('no-config-stop');
  const transcript = transcriptOf(dir, edited(dir, 'src/a.ts'));
  assertSilent(dir, STOP, { transcript_path: transcript });
});

test('isWithin: la radice è dentro se stessa, una sottocartella è dentro, una cartella esterna no', () => {
  const root = tmpDir('within');
  assert.strictEqual(lib.isWithin(root, root), true);
  assert.strictEqual(lib.isWithin(path.join(root, 'src'), root), true);
  assert.strictEqual(lib.isWithin(path.dirname(root), root), false);
});

test('atLeast: senza cfg legge la config del progetto, e una major mancante resta attiva', () => {
  const dir = tmpDir('atleast');
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify({ framework: { name: 'angular', version: 20 } }));
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.strictEqual(lib.atLeast(19), true);
  assert.strictEqual(lib.atLeast(21), false);
});

test('pendingTests: una config senza sottoprogetti non attribuisce nulla', () => {
  const dir = tmpDir('pending-nosub');
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify({ test: { runner: 'vitest', command: 'pnpm test' } }));
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.deepStrictEqual(lib.pendingTests(transcriptOf(dir, edited(dir, 'src/a.ts'))), []);
});

// --- pre-commit ---------------------------------------------------------------------------

test('pre-commit: un commit senza cwd nel payload viene giudicato dalla cartella del progetto', () => {
  const dir = project({ git: { protectedBranches: { commit: ['main'], push: ['main'] } } });
  execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'main'], { stdio: 'ignore' });
  assertBlocks(dir, PRE_COMMIT, { tool_name: 'Bash', tool_input: { command: 'git commit -m "x"' } }, 'branch protetto');
});

// Un indice git corrotto: `git diff --cached` fallisce, e l'hook non deve bloccare.
test('pre-commit: un indice git illeggibile non blocca il commit', () => {
  const dir = project();
  execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'feature/x'], { stdio: 'ignore' });
  fs.writeFileSync(path.join(dir, '.git', 'index'), 'non un indice');
  assertAllows(dir, PRE_COMMIT, { tool_name: 'Bash', tool_input: { command: 'git commit -m "x"' }, cwd: dir });
});

// --- toolchain: PyPI, rtk, forge ------------------------------------------------------------

test('graphify: una risposta di PyPI senza campo info non dà una versione', () => {
  const bin = installFakeBin({ curl: '{}', graphify: 'graphify 9.9.9\n' });
  process.env.PATH = `${bin}${path.delimiter}${SYSTEM}`;
  assert.strictEqual(toolchain.graphify(true).latest, null);
});

test('rtkState: rtk installato ma con --version che fallisce, versione sconosciuta', () => {
  const bin = installFakeBin({ rtk: 'rtk 1.0.0\n' });
  process.env.PATH = `${bin}${path.delimiter}${SYSTEM}`;
  process.env.FAKE_RTK_FAIL = '1';
  try {
    const state = toolchain.rtkState(false);
    assert.strictEqual(state.installed, true);
    assert.strictEqual(state.version, null);
  } finally {
    delete process.env.FAKE_RTK_FAIL;
  }
});

test('graphifyHookRows: una config senza sottoprogetti non produce righe', () => {
  assert.deepStrictEqual(toolchain.graphifyHookRows({}), []);
});

test('forgeRows: forge senza host, non autenticato, propone il login senza --hostname', () => {
  const [row] = toolchain.forgeRows({ name: 'gitlab', label: 'GitLab', cli: 'glab', install: 'x', host: null, login: 'glab auth login', installed: true, authenticated: false });
  assert.strictEqual(row.detail, 'installata, non autenticata');
  assert.strictEqual(row.fix, 'glab auth login');
});

test('forgeRows: forge senza host e autenticato', () => {
  const [row] = toolchain.forgeRows({ name: 'gitlab', label: 'GitLab', cli: 'glab', install: 'x', host: null, login: 'glab auth login', installed: true, authenticated: true });
  assert.strictEqual(row.detail, 'autenticata');
});

test('forgeRows: CLI installata senza verifica dell\'autenticazione', () => {
  const [row] = toolchain.forgeRows({ name: 'gitlab', label: 'GitLab', cli: 'glab', install: 'x', host: 'h.example', login: 'glab auth login', installed: true, authenticated: null });
  assert.strictEqual(row.detail, 'installata');
});

test('forge: remoto locale, senza host, il login non nomina un host', () => {
  const dir = tmpDir('forge-local');
  execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'develop'], { stdio: 'ignore' });
  execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', '/srv/git/repo.git'], { stdio: 'ignore' });
  process.env.CLAUDE_PROJECT_DIR = dir;
  const bin = installFakeBin({ glab: 'ok\n' });
  process.env.PATH = `${bin}${path.delimiter}${SYSTEM}`;
  const state = toolchain.forge({ git: { forge: 'gitlab' } }, true);
  assert.strictEqual(state.host, null);
  assert.strictEqual(state.login, 'glab auth login');
  assert.strictEqual(state.authenticated, true);
});

// --- impostazioni globali e registro dei plugin (processo a sé) -------------------------------

test('caveman: impostazioni globali con voci senza hooks o senza comando', () => {
  const home = tmpDir('caveman-home');
  writeFile(path.join(home, '.claude', 'settings.json'), JSON.stringify({ hooks: { PreToolUse: [{}, { hooks: [{}] }] } }));
  const bin = installFakeBin({ caveman: '{}' });
  const state = inFreshProcess('(t) => t.cavemanState()', { home, bin });
  assert.strictEqual(state.hooksInstalled, false);
  assert.strictEqual(state.version, null);
  assert.strictEqual(state.ready, false, 'un JSON valido senza il campo ready non è pronto');
});

test('kit: il plugin registrato senza il marketplace nel nome non ha un marketplace', () => {
  const home = tmpDir('kit-nomarket');
  writeFile(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'frontend-kit': [{}] } }));
  const bin = installFakeBin({});
  const state = inFreshProcess('(t) => t.kit(false)', { home, bin });
  assert.strictEqual(state.marketplace, null);
});

test('kit: senza il registro dei marketplace non c\'è una sorgente da confrontare', () => {
  const home = tmpDir('kit-noknown');
  writeFile(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'frontend-kit@market': [{}] } }));
  const bin = installFakeBin({});
  const state = inFreshProcess('(t) => t.kit(false)', { home, bin });
  assert.strictEqual(state.marketplace, 'market');
  assert.strictEqual(state.sourceDir, null);
});

// --- ultimi rami -----------------------------------------------------------------------------

// Il lock può sparire mentre il rebuild è in corso: la rimozione nel finally non deve esplodere.
test('withLock: se il lock sparisce durante il lavoro, il rilascio non lancia', () => {
  const graphify = require('../../graphify');
  const dir = tmpDir('lock-vanish');
  fs.mkdirSync(path.join(dir, 'graphify-out'), { recursive: true });
  const lock = path.join(dir, 'graphify-out', '.frontend-kit-refresh.lock');
  assert.strictEqual(graphify.withLock(dir, () => { fs.unlinkSync(lock); return 'fatto'; }), 'fatto');
});

test('projectDir: senza CLAUDE_PROJECT_DIR usa la cartella corrente', () => {
  const previous = process.env.CLAUDE_PROJECT_DIR;
  delete process.env.CLAUDE_PROJECT_DIR;
  try {
    assert.strictEqual(lib.projectDir(), process.cwd());
  } finally {
    process.env.CLAUDE_PROJECT_DIR = previous;
  }
});

test('pre-commit: git -C con un percorso relativo, senza cwd nel payload, risolve dalla cartella del progetto', () => {
  const dir = project({ git: { protectedBranches: { commit: ['main'], push: ['main'] } } });
  execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'main'], { stdio: 'ignore' });
  assertBlocks(dir, PRE_COMMIT, { tool_name: 'Bash', tool_input: { command: 'git -C . commit -m "x"' } }, 'branch protetto');
});

test('pre-commit: git -C con un percorso relativo e cwd nel payload risolve dal cwd', () => {
  const dir = project({ git: { protectedBranches: { commit: ['main'], push: ['main'] } } });
  execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'main'], { stdio: 'ignore' });
  assertBlocks(dir, PRE_COMMIT, { tool_name: 'Bash', tool_input: { command: 'git -C . commit -m "x"' }, cwd: dir }, 'branch protetto');
});

test('graphify: pipx senza il pacchetto graphifyy non fornisce una versione', () => {
  const bin = installFakeBin({ pipx: '{"venvs":{}}', graphify: 'graphify 9.9.9\n', curl: '' });
  process.env.PATH = `${bin}${path.delimiter}${SYSTEM}`;
  assert.strictEqual(toolchain.graphify(true).cli, '9.9.9');
});

test('graphify: una risposta di PyPI con info ma senza version non dà una versione', () => {
  const bin = installFakeBin({ curl: '{"info":{}}', graphify: 'graphify 9.9.9\n' });
  process.env.PATH = `${bin}${path.delimiter}${SYSTEM}`;
  assert.strictEqual(toolchain.graphify(true).latest, null);
});

test('graphifyHookRows: senza argomenti usa la config del progetto', () => {
  const dir = tmpDir('hookrows-noarg');
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify({ subprojects: ['.'] }));
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.ok(toolchain.graphifyHookRows().length >= 1);
});

// --- robustezza: sottoprogetti non validi -----------------------------------------------------

test('normalize: sottoprogetti che non sono stringhe vengono scartati, un valore che non è un elenco svuota la lista', () => {
  assert.deepStrictEqual(lib.normalize({ subprojects: [5, 'apps/web', null] }).subprojects, ['apps/web']);
  assert.deepStrictEqual(lib.normalize({ subprojects: 'apps/web' }).subprojects, []);
});

test('session-start: un sottoprogetto numerico non fa uscire l\'hook con errore', () => {
  const dir = project({ subprojects: [5] });
  const bin = installFakeBin({ curl: '', brew: '', claude: '', graphify: 'graphify 9.9.9\n' });
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'session-start.js')], {
    input: JSON.stringify({ cwd: dir }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: tmpDir('num-home'), PATH: `${bin}${path.delimiter}${SYSTEM}` },
  });
  assert.strictEqual(r.status, 0, `uscita ${r.status}: ${(r.stderr || '').split('\n')[0]}`);
});

void run;
void assertBlocks;
void writeFile;
