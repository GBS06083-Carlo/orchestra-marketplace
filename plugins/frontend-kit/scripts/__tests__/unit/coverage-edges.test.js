// Casi di confine rimasti fuori dalle altre suite: CLI del forge autenticata o
// no, sottoprogetti con hook mancanti, rtk assente, caveman senza versione,
// cache vecchia o malformata.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');

const SCRIPTS = path.resolve(__dirname, '..', '..');
const SYSTEM = `${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`;

// Repository con un remote GitLab su un dominio aziendale e la config del forge.
function gitlabProject() {
  const dir = tmpDir('forge-edge');
  execFileSync('git', ['init', '-q', '-b', 'develop', dir], { stdio: 'ignore' });
  execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', 'https://gitlab.azienda.it/team/app.git'], { stdio: 'ignore' });
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify({ git: { forge: 'gitlab' } }));
  process.env.CLAUDE_PROJECT_DIR = dir;
  return dir;
}

test('forge: CLI autenticata sull\'host del remoto, riga ok che nomina l\'host', () => {
  gitlabProject();
  const bin = installFakeBin({ glab: 'ok\n' });
  process.env.PATH = `${bin}${path.delimiter}${SYSTEM}`;
  const toolchain = require('../../toolchain');
  const [row] = toolchain.forgeRows(toolchain.forge({ git: { forge: 'gitlab' } }, true));
  assert.strictEqual(row.level, 'ok');
  assert.match(row.detail, /autenticata su gitlab\.azienda\.it/);
});

test('forge: CLI installata ma non autenticata, login sull\'host del remoto', () => {
  gitlabProject();
  const bin = installFakeBin({ glab: 'ok\n' });
  process.env.PATH = `${bin}${path.delimiter}${SYSTEM}`;
  process.env.FAKE_GLAB_FAIL = '1';
  try {
    const toolchain = require('../../toolchain');
    const [row] = toolchain.forgeRows(toolchain.forge({ git: { forge: 'gitlab' } }, true));
    assert.strictEqual(row.level, 'missing');
    assert.strictEqual(row.fix, 'glab auth login --hostname gitlab.azienda.it');
  } finally {
    delete process.env.FAKE_GLAB_FAIL;
  }
});

test('forge: CLI assente, riga con il comando di installazione della piattaforma', () => {
  gitlabProject();
  process.env.PATH = `${tmpDir('no-glab')}${path.delimiter}${SYSTEM}`;
  const toolchain = require('../../toolchain');
  const [row] = toolchain.forgeRows(toolchain.forge({ git: { forge: 'gitlab' } }, false));
  assert.strictEqual(row.level, 'missing');
  assert.ok(row.fix.length > 0);
});

// Sottoprogetto con grafo e hook mancanti: il comando va eseguito nella sua cartella.
test('graphifyHookRows: un sottoprogetto con grafo e hook mancanti propone il comando nella sua cartella', () => {
  const dir = tmpDir('sub-hooks');
  process.env.CLAUDE_PROJECT_DIR = dir;
  writeFile(path.join(dir, 'apps', 'web', 'graphify-out', 'graph.json'), '{}');
  fs.mkdirSync(path.join(dir, 'apps', 'web', '.git', 'hooks'), { recursive: true });
  const toolchain = require('../../toolchain');
  const rows = toolchain.graphifyHookRows({ subprojects: ['apps/web'] });
  const missing = rows.find((row) => row.level === 'missing');
  assert.strictEqual(missing.fix, '(cd apps/web && graphify hook install)');
});

// rtk assente: la versione resta sconosciuta e la riga propone l'installazione.
test('rtkState: rtk non installato, versione sconosciuta', () => {
  process.env.PATH = `${tmpDir('no-rtk')}${path.delimiter}${SYSTEM}`;
  const toolchain = require('../../toolchain');
  const state = toolchain.rtkState(false);
  assert.strictEqual(state.installed, false);
  assert.strictEqual(state.version, null);
});

// caveman senza versione leggibile: la riga CLI dice solo che è installata.
test('cavemanRows: CLI installata senza versione leggibile', () => {
  const toolchain = require('../../toolchain');
  const cli = toolchain.cavemanRows({ cliInstalled: true, version: null, ready: true, hooksInstalled: true, mcpConnected: true })[0];
  assert.strictEqual(cli.detail, 'installata');
});

// --- cache della sessione ----------------------------------------------------------

function sessionEnv(dir, home) {
  const bin = installFakeBin({ curl: '', brew: '', claude: '', graphify: 'graphify 9.9.9\n' });
  return { CLAUDE_PROJECT_DIR: dir, HOME: home, PATH: `${bin}${path.delimiter}${SYSTEM}` };
}

function sessionOut(dir, home) {
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'session-start.js')], {
    input: JSON.stringify({ cwd: dir }), encoding: 'utf8', env: sessionEnv(dir, home),
  });
  return { code: r.status, text: JSON.parse(r.stdout).hookSpecificOutput.additionalContext };
}

function configured() {
  const dir = tmpDir('cache-proj');
  writeFile(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify({
    framework: { name: 'angular', version: 20 }, packageManager: 'pnpm', subprojects: ['.'],
    test: { runner: 'vitest', command: 'pnpm test' }, lint: 'pnpm lint', build: 'pnpm build',
    i18n: { dir: null, reference: null }, styles: { varPrefix: null, requireFallback: true, designSystem: null },
    docs: { jsdoc: true, generate: null, dir: null },
    git: { forge: null, protectedBranches: { commit: ['main'], push: ['main'] } },
    graphify: { keepVersions: 3, logLines: 500 }, generated: [], credentials: [],
  }));
  return dir;
}

// Cache vecchia di più di un giorno ma con le versioni attuali: si mostra e si ricalcola.
test('session-start: cache vecchia con le versioni attuali viene mostrata e ricalcolata in background', () => {
  const dir = configured();
  const home = tmpDir('cache-old');
  // Stesso PATH della sessione, così le versioni locali coincidono.
  const bin = installFakeBin({ curl: '', brew: '', claude: '', graphify: 'graphify 9.9.9\n' });
  process.env.PATH = `${bin}${path.delimiter}${SYSTEM}`;
  const toolchain = require('../../toolchain');
  const cacheFile = path.join(home, '.cache', 'frontend-kit', 'toolchain.json');
  writeFile(cacheFile, JSON.stringify({ at: 0, versions: toolchain.localVersions(), rows: [{ level: 'outdated', what: 'riga-vecchia', detail: 'x', fix: 'cmd', scope: 'kit' }] }));
  const { text } = sessionOut(dir, home);
  assert.match(text, /riga-vecchia/);
  assert.match(text, /da aggiornare/);
});

// Un file di cache che è JSON ma non ha la forma attesa non si mostra.
test('session-start: cache con JSON null viene ignorata', () => {
  const dir = configured();
  const home = tmpDir('cache-null');
  writeFile(path.join(home, '.cache', 'frontend-kit', 'toolchain.json'), 'null');
  const { code } = sessionOut(dir, home);
  assert.strictEqual(code, 0);
});
