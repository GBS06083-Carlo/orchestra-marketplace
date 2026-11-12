// Toolchain del kit: confronto di versione, comandi per piattaforma, CLI del
// forge, stato del plugin rispetto alla sorgente, rtk e caveman.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { tmpDir, writeFile } = require('./fixtures');

const toolchain = require('../../toolchain');

// --- confronto di versione ----------------------------------------------------------

[
  ['0.9.72', '0.9.97', true],
  ['0.9.97', '0.9.97', false],
  ['1.0.0', '0.9.99', false],
  ['0.9.9', '0.9.10', true],
  ['1.2', '1.2.1', true],
  [null, '1.0.0', null],
  ['1.0.0', null, null],
].forEach(([current, latest, expected]) => {
  test(`isOutdated(${current}, ${latest}) === ${expected}`, () => {
    assert.strictEqual(toolchain.isOutdated(current, latest), expected);
  });
});

// --- comandi per piattaforma -----------------------------------------------------------

const PLATFORM_HINT = { default: 'brew install gh', win32: 'winget install gh' };
test('platformPick: win32 sceglie la voce dedicata', () => {
  assert.strictEqual(toolchain.platformPick(PLATFORM_HINT, 'win32'), 'winget install gh');
});
test('platformPick: darwin ricade sul default', () => {
  assert.strictEqual(toolchain.platformPick(PLATFORM_HINT, 'darwin'), 'brew install gh');
});
test('platformPick: linux ricade sul default', () => {
  assert.strictEqual(toolchain.platformPick(PLATFORM_HINT, 'linux'), 'brew install gh');
});
test('platformPick: una stringa pura vale per ogni piattaforma', () => {
  assert.strictEqual(toolchain.platformPick('solo questo', 'win32'), 'solo questo');
});

// --- caveman ------------------------------------------------------------------------------

test('cavemanRows: CLI assente produce una sola riga con il comando di installazione', () => {
  const rows = toolchain.cavemanRows({ cliInstalled: false });
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].fix, 'npm install -g @caveman-ai/cli');
});

const CAVEMAN_OK = { cliInstalled: true, version: '1.2.1', ready: true, hooksInstalled: true, mcpConnected: true };

test('cavemanRows: tutto a posto, sole righe ok', () => {
  assert.ok(toolchain.cavemanRows(CAVEMAN_OK).every((row) => row.level === 'ok' && row.fix === null));
});

test('cavemanRows: tutto a posto produce 4 righe', () => {
  assert.strictEqual(toolchain.cavemanRows(CAVEMAN_OK).length, 4);
});

test('cavemanRows: binari mancanti propongono setup --install', () => {
  const row = toolchain.cavemanRows({ ...CAVEMAN_OK, ready: false }).find((r) => r.what === 'caveman (binari locali)');
  assert.strictEqual(row.level, 'missing');
  assert.strictEqual(row.fix, 'caveman setup --install');
});

test('cavemanRows: hook mancante propone hooks install', () => {
  const row = toolchain.cavemanRows({ ...CAVEMAN_OK, hooksInstalled: false }).find((r) => r.what === 'caveman (hook Claude Code)');
  assert.strictEqual(row.level, 'missing');
  assert.strictEqual(row.fix, 'caveman hooks install claude');
});

test('cavemanRows: MCP non connesso propone mcp install', () => {
  const row = toolchain.cavemanRows({ ...CAVEMAN_OK, mcpConnected: false }).find((r) => r.what === 'caveman (MCP)');
  assert.strictEqual(row.level, 'missing');
  assert.strictEqual(row.fix, 'caveman mcp install claude --server caveman');
});

// --- rtk ------------------------------------------------------------------------------------

const RTK_OK = { installed: true, version: '0.45.0', hookInstalled: true, latest: null };

test('rtkRows: CLI assente produce una sola riga con brew install', () => {
  const rows = toolchain.rtkRows({ installed: false });
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].fix, 'brew install rtk');
});

test('rtkRows: CLI e hook presenti, sole righe ok', () => {
  assert.ok(toolchain.rtkRows(RTK_OK).every((row) => row.level === 'ok' && row.fix === null));
});

test('rtkRows: senza un confronto possibile la CLI resta ok', () => {
  assert.strictEqual(toolchain.rtkRows(RTK_OK).find((row) => row.what === 'rtk (CLI)').level, 'ok');
});

test('rtkRows: CLI da aggiornare propone brew upgrade', () => {
  const row = toolchain.rtkRows({ ...RTK_OK, latest: '1.1.0' }).find((r) => r.what === 'rtk (CLI)');
  assert.strictEqual(row.level, 'outdated');
  assert.strictEqual(row.fix, 'brew upgrade rtk');
});

test('rtkRows: hook assente segnalato come missing con un comando', () => {
  const row = toolchain.rtkRows({ ...RTK_OK, hookInstalled: false }).find((r) => r.what === 'rtk (hook Claude Code)');
  assert.strictEqual(row.level, 'missing');
  assert.ok(typeof row.fix === 'string' && row.fix.length > 0);
});

// --- stato del kit ------------------------------------------------------------------------

const KIT = { installed: '0.1.3', marketplace: 'orchestra-frontend-marketplace', source: '0.1.3', sourceDir: '/tmp/kit', behindOrigin: false };

test('kit: allineato produce una sola riga ok', () => {
  const rows = toolchain.kitRows(KIT);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].level, 'ok');
});

test('kit: cache indietro propone plugin update', () => {
  const rows = toolchain.kitRows({ ...KIT, installed: '0.1.1' });
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].level, 'outdated');
  assert.strictEqual(rows[0].fix, `claude plugin update frontend-kit@${KIT.marketplace}`);
});

test('kit: sorgente indietro propone marketplace update', () => {
  const rows = toolchain.kitRows({ ...KIT, behindOrigin: true });
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[1].fix, `claude plugin marketplace update ${KIT.marketplace}`);
});

test('kit: non installato non produce righe', () => {
  assert.strictEqual(toolchain.kitRows({ installed: null }).length, 0);
});

test('kit: versione installata più avanti del sorgente non propone nulla', () => {
  assert.ok(toolchain.kitRows({ ...KIT, source: '0.1.1' }).every((row) => row.fix === null));
});

// --- behindOrigin su repository veri, con un remote bare -----------------------------------

function gitRepos() {
  const root = tmpDir('git-origin');
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const origin = path.join(root, 'origin.git');
  const work = path.join(root, 'work');
  const clone = path.join(root, 'clone');
  execFileSync('git', ['init', '--bare', '-b', 'main', origin], { stdio: 'ignore' });
  execFileSync('git', ['clone', origin, work], { stdio: 'ignore' });
  git(work, 'config', 'user.email', 'test@example.com');
  git(work, 'config', 'user.name', 'test');
  writeFile(path.join(work, 'a.txt'), 'uno\n');
  git(work, 'add', '.');
  git(work, 'commit', '-m', 'primo');
  git(work, 'push', '-u', 'origin', 'main');
  execFileSync('git', ['clone', origin, clone], { stdio: 'ignore' });
  return { root, git, work, clone };
}

test('behindOrigin: clone allineato', () => {
  const { clone } = gitRepos();
  assert.strictEqual(toolchain.behindOrigin(clone), false);
});

test('behindOrigin: commit nuovi su origin', () => {
  const { git, work, clone } = gitRepos();
  writeFile(path.join(work, 'b.txt'), 'due\n');
  git(work, 'add', '.');
  git(work, 'commit', '-m', 'secondo');
  git(work, 'push');
  assert.strictEqual(toolchain.behindOrigin(clone), true);
});

// Lavoro locale non pushato: siamo avanti, non indietro.
test('behindOrigin: commit locali non pushati non producono un aggiornamento', () => {
  const { git, clone } = gitRepos();
  git(clone, 'config', 'user.email', 'test@example.com');
  git(clone, 'config', 'user.name', 'test');
  writeFile(path.join(clone, 'c.txt'), 'tre\n');
  git(clone, 'add', '.');
  git(clone, 'commit', '-m', 'locale');
  assert.strictEqual(toolchain.behindOrigin(clone), false);
});

test('behindOrigin: cartella non git non risponde', () => {
  assert.strictEqual(toolchain.behindOrigin(tmpDir('non-git')), null);
});

// --- CLI del forge ---------------------------------------------------------------------------

[
  ['gitlab dichiarato', { git: { forge: 'gitlab' } }, '', 'gitlab'],
  ['github dichiarato', { git: { forge: 'github' } }, '', 'github'],
  ['la configurazione prevale sull\'URL', { git: { forge: 'gitlab' } }, 'https://github.com/a/b.git', 'gitlab'],
  ['none spegne il controllo', { git: { forge: 'none' } }, 'https://github.com/a/b.git', null],
  ['null dichiarato: non è un forge, anche con URL GitHub', { git: { forge: null } }, 'https://github.com/a/b.git', null],
  ['valore non riconosciuto spegne il controllo', { git: { forge: 'bitbucket' } }, '', null],
  ['github dall\'URL', {}, 'git@github.com:a/b.git', 'github'],
  ['gitlab self-hosted dall\'URL', {}, 'https://gitlab.azienda.it/a/b.git', 'gitlab'],
  ['host che non è un forge', {}, 'https://git.azienda.it/a/b.git', null],
  ['nessun remoto', {}, '', null],
].forEach(([label, cfg, url, expected]) => {
  test(`forgeName: ${label}`, () => {
    assert.strictEqual(toolchain.forgeName(cfg, url), expected);
  });
});

[
  ['SSH scp-like', 'git@gitlab.fabrick.dev:gruppo/repo.git', 'gitlab.fabrick.dev'],
  ['HTTPS', 'https://github.com/owner/repo.git', 'github.com'],
  ['HTTPS con utente', 'https://utente@gitlab.azienda.it/g/r.git', 'gitlab.azienda.it'],
  ['SSH con schema e porta', 'ssh://git@gitlab.azienda.it:2222/g/r.git', 'gitlab.azienda.it'],
  ['percorso locale', '/srv/git/repo.git', null],
  ['vuoto', '', null],
].forEach(([label, url, expected]) => {
  test(`remoteHost: ${label}`, () => {
    assert.strictEqual(toolchain.remoteHost(url), expected);
  });
});

const HOST = 'gitlab.fabrick.dev';
const FORGE = { name: 'gitlab', label: 'GitLab', cli: 'glab', install: 'brew install glab', host: HOST, login: `glab auth login --hostname ${HOST}` };

test('forgeRows: nessun forge, nessuna riga', () => {
  assert.strictEqual(toolchain.forgeRows(null).length, 0);
});

test('forgeRows: CLI assente propone l\'installazione', () => {
  const [row] = toolchain.forgeRows({ ...FORGE, installed: false, authenticated: null });
  assert.strictEqual(row.level, 'missing');
  assert.strictEqual(row.fix, 'brew install glab');
});

test('forgeRows: CLI non autenticata propone il login sull\'host giusto', () => {
  const [row] = toolchain.forgeRows({ ...FORGE, installed: true, authenticated: false });
  assert.strictEqual(row.level, 'missing');
  assert.strictEqual(row.fix, `glab auth login --hostname ${HOST}`);
});

test('forgeRows: CLI pronta non propone nulla', () => {
  const [row] = toolchain.forgeRows({ ...FORGE, installed: true, authenticated: true });
  assert.strictEqual(row.level, 'ok');
  assert.strictEqual(row.fix, null);
});

test('forgeRows: la riga nomina l\'host, non la sola CLI', () => {
  assert.ok(toolchain.forgeRows({ ...FORGE, installed: true, authenticated: true })[0].detail.includes(HOST));
});

test('forgeRows: le righe sono marcate project, per non finire in una cache condivisa', () => {
  assert.ok(toolchain.forgeRows({ ...FORGE, installed: true, authenticated: true }).every((row) => row.scope === 'project'));
});

test('forge: repository senza remoto non produce righe', () => {
  const dir = tmpDir('forge-noremote');
  execFileSync('git', ['init', '-q', dir], { stdio: 'ignore' });
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.strictEqual(toolchain.forgeRows(toolchain.forge({}, false)).length, 0);
});

// --- diagnosi complessiva --------------------------------------------------------------------

test('diagnose: produce righe', () => {
  assert.ok(toolchain.diagnose(false).length >= 4);
});

test('diagnose: ogni riga ha livello, nome e descrizione', () => {
  assert.ok(toolchain.diagnose(false).every((row) => row.level && row.what && row.detail !== undefined));
});

test('diagnose: le righe ok non propongono comandi', () => {
  assert.ok(toolchain.diagnose(false).filter((row) => row.level === 'ok').every((row) => row.fix === null));
});

test('diagnose: le righe da sistemare portano un comando', () => {
  assert.ok(toolchain.diagnose(false).filter((row) => row.level === 'missing' || row.level === 'outdated').every((row) => typeof row.fix === 'string' && row.fix.length > 0));
});

test('actionable: filtra le sole righe con comando', () => {
  assert.ok(toolchain.actionable(toolchain.diagnose(false)).every((row) => row.fix));
});
