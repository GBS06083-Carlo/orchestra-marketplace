const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { config, context, resolveProject, configStatus, exitUnlessConfigured, npmLockWiringNotice, planPackageScripts, CONFIG_FILE } = require('./lib');

exitUnlessConfigured();
const toolchain = require('./toolchain');

const { CACHE_DIR, CACHE_FILE: CACHE } = toolchain;
const LOCK = path.join(CACHE_DIR, 'toolchain.lock');
const DAY = 24 * 60 * 60 * 1000;
const LOCK_TTL = 10 * 60 * 1000;

// Processo figlio lanciato in background da `startBackgroundRefresh`: riscrive la
// cache e poi termina. Va gestito prima di tutto il resto, perché il resto
// stampa il contesto per la sessione e chiude il processo.
if (process.argv.includes('--refresh-cache')) {
  refreshCache();
  process.exit(0);
}

// Il controllo degli aggiornamenti interroga la rete (PyPI, `git ls-remote`,
// `brew`, `claude`, `caveman`) e una diagnosi completa può superare da sola il
// timeout dell'hook di 10 s. Un hook ucciso dal timeout non arriva a scrivere la
// cache: ogni sessione ripeteva quindi la stessa attesa e cadeva nello stesso
// timeout, finché la rete non rispondeva in tempo.
//
// Per questo l'avvio non interroga mai la rete. Legge la cache anche se è
// scaduta e, se è scaduta, lancia in background un processo che la riscrive:
// l'esito dell'aggiornamento arriva alla sessione successiva.
//
// Fa eccezione lo stato del kit installato: è un confronto fra due file locali,
// costa niente e cambia proprio nel momento in cui l'utente agisce. Lasciarlo
// in cache significherebbe continuare a proporre per un giorno un aggiornamento
// già applicato — o tacere per un giorno su uno appena scaricato.
//
// Le righe `scope: 'project'` sono escluse per un motivo diverso: la cache è
// una sola per utente, mentre quelle dipendono dal progetto aperto — il suo
// remoto, i suoi git hook, la sua skill graphify. Una riga su `glab` calcolata
// stamattina su un progetto GitLab non deve comparire nel pomeriggio su un
// progetto GitHub, né un git hook mancante seguire il repository sbagliato. Un
// riallineo della skill, poi, cambia i file del repository e non le versioni
// della macchina: la cache non se ne accorge e continuerebbe a proporlo per
// un giorno. Si ricalcolano qui,
// dove il progetto è quello giusto, e senza toccare la rete: all'avvio
// interessa se la CLI c'è, non se la sessione è ancora autenticata — quello
// lo verifica `/frontend-kit:doctor`, che gira su richiesta e nel progetto corrente.
function toolchainRows() {
  const fresh = toolchain.kitRows(toolchain.kit(false))
    .concat(toolchain.forgeRows(toolchain.forge(config(), false)))
    .concat(toolchain.graphifySkillRows(toolchain.localVersions().graphify, config()))
    .concat(toolchain.graphifyHookRows(config()))
    .concat(toolchain.testStateIgnoreRows())
    .concat(toolchain.coverageReporterRows());
  const recomputed = new Set(fresh.map((row) => row.what));
  return fresh.concat(cachedRows().filter((row) => row.scope !== 'project' && !recomputed.has(row.what)));
}

function cachedRows() {
  const cached = readCache();
  // Un upgrade fatto dopo il calcolo rende la cache falsa: non si mostra, si ricalcola.
  const sameMachine = cached && JSON.stringify(cached.versions) === JSON.stringify(toolchain.localVersions());
  if (!cached || !sameMachine || Date.now() - cached.at >= DAY) {
    startBackgroundRefresh();
  }
  return cached && sameMachine ? cached.rows : [];
}

function readCache() {
  try {
    const cached = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
    return cached && typeof cached.at === 'number' && Array.isArray(cached.rows) ? cached : null;
  } catch {
    return null;
  }
}

// Il lock evita che ogni sessione avviata durante lo stesso refresh ne lanci
// un altro. Scade da solo, così un figlio morto senza ripulirlo non blocca le
// sessioni successive.
function refreshRunning() {
  try {
    return Date.now() - fs.statSync(LOCK).mtimeMs < LOCK_TTL;
  } catch {
    return false;
  }
}

function startBackgroundRefresh() {
  if (refreshRunning()) {
    return;
  }
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(LOCK, String(Date.now()));
    const child = spawn(process.execPath, [__filename, '--refresh-cache'], { detached: true, stdio: 'ignore' });
    child.unref();
  } catch {
    // senza processo in background la sessione parte lo stesso, senza riepilogo di aggiornamento
  }
}

function refreshCache() {
  try {
    toolchain.saveCache(toolchain.diagnose(true));
  } finally {
    fs.rmSync(LOCK, { force: true });
  }
}

// Blocco mostrato solo quando c'è qualcosa da fare: niente rumore a sessione sana.
function toolchainNotice() {
  const todo = toolchain.actionable(toolchainRows());
  if (todo.length === 0) {
    return '';
  }
  const lines = todo.map((row) => {
    const prefix = row.level === 'outdated' ? 'da aggiornare' : 'manca';
    return `- ${row.what} (${prefix}: ${row.detail})\n    ${row.fix}`;
  });
  return `\n\nStrumenti del kit — ${todo.length} da sistemare. Sono obbligatori: finché non sono a posto il kit non è pronto.\n${lines.join('\n')}\nEsegui /frontend-kit:doctor per installarli.`;
}

const cfg = config();
const status = configStatus();
const notices = [];
if (status.error) {
  notices.push(`${CONFIG_FILE} non si legge (${status.error}): nessuna regola di progetto è attiva finché non è corretto.`);
} else if (status.missing.length > 0) {
  notices.push(`${CONFIG_FILE} è incompleto: mancano ${status.missing.join(', ')}. Dichiarali con la skill frontend-kit:init; finché mancano, le regole che dipendono da quei campi sono spente.`);
}
for (const project of cfg.subprojects ?? []) {
  const label = project === '.' ? 'progetto' : project;
  const plan = planPackageScripts(resolveProject(project), cfg.packageManager, label);
  if (plan) {
    notices.push(`Script da allineare a ${cfg.packageManager}: ${plan.changes.join('; ')}. Esegui /frontend-kit:doctor per applicare le correzioni dopo la tua conferma.`);
  }
  const notice = npmLockWiringNotice(resolveProject(project), label);
  if (notice) {
    notices.push(notice);
  }
}
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

const rows = (cfg.subprojects ?? []).map((project) => {
  const dir = resolveProject(project);
  const label = project === '.' ? 'progetto' : project;
  try {
    const branch = git(dir, 'rev-parse', '--abbrev-ref', 'HEAD');
    const dirty = git(dir, 'status', '--porcelain').split('\n').filter(Boolean).length;
    return `- ${label}: ${branch}, ${dirty === 0 ? 'pulito' : `${dirty} file modificati`}`;
  } catch {
    return `- ${label}: stato git non disponibile`;
  }
});

const multi = (cfg.subprojects ?? []).length > 1;
const stack = `${cfg.framework?.name ?? 'framework non dichiarato'}${cfg.framework?.version ? ` ${cfg.framework.version}` : ''}`;
const head = `frontend-kit (${stack}, ${cfg.packageManager ?? 'package manager non dichiarato'}, ${cfg.test?.runner ?? 'runner non dichiarato'} ≥ ${cfg.test.threshold}%)${multi ? ' — workspace multi-repo: usa sempre `git -C <sottoprogetto>`' : ''}`;
const lines = [head, ...notices, ...rows].join('\n');
context('SessionStart', `${lines}${toolchainNotice()}`);
