const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { config, isConfigured, context, resolveProject, CONFIG_FILE } = require('./lib');
const toolchain = require('./toolchain');

const CACHE = path.join(os.homedir(), '.cache', 'frontend-kit', 'toolchain.json');
const DAY = 24 * 60 * 60 * 1000;

// Il controllo degli aggiornamenti interroga la rete: lo si fa al più una volta
// al giorno, e il resto delle sessioni legge l'esito dalla cache. Una sessione
// non deve aspettare PyPI per partire.
//
// Fa eccezione lo stato del kit installato: è un confronto fra due file locali,
// costa niente e cambia proprio nel momento in cui l'utente agisce. Lasciarlo
// in cache significherebbe continuare a proporre per un giorno un aggiornamento
// già applicato — o tacere per un giorno su uno appena scaricato.
//
// Le righe `scope: 'project'` sono escluse per un motivo diverso: la cache è
// una sola per utente, mentre quelle dipendono dal progetto aperto — il suo
// remoto, i suoi git hook. Una riga su `glab` calcolata stamattina su un
// progetto GitLab non deve comparire nel pomeriggio su un progetto GitHub, né
// un git hook mancante seguire il repository sbagliato. Si ricalcolano qui,
// dove il progetto è quello giusto, e senza toccare la rete: all'avvio
// interessa se la CLI c'è, non se la sessione è ancora autenticata — quello
// lo verifica `/fe-kit-doctor`, che gira su richiesta e nel progetto corrente.
function toolchainRows() {
  const fresh = toolchain.kitRows(toolchain.kit(false))
    .concat(toolchain.forgeRows(toolchain.forge(config(), false)))
    .concat(toolchain.graphifyHookRows(config()));
  const recomputed = new Set(fresh.map((row) => row.what));
  return fresh.concat(cachedRows().filter((row) => row.scope !== 'project' && !recomputed.has(row.what)));
}

function cachedRows() {
  let cached = null;
  try {
    cached = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  } catch {
    cached = null;
  }

  const fresh = cached && typeof cached.at === 'number' && Date.now() - cached.at < DAY;
  if (fresh) {
    return cached.rows;
  }

  const rows = toolchain.diagnose(true);
  try {
    fs.mkdirSync(path.dirname(CACHE), { recursive: true });
    fs.writeFileSync(CACHE, JSON.stringify({ at: Date.now(), rows }));
  } catch {
    // una cache non scrivibile non deve impedire la diagnosi
  }
  return rows;
}

// Blocco mostrato solo quando c'è qualcosa da fare: niente rumore a sessione sana.
function toolchainNotice() {
  let rows;
  try {
    rows = toolchainRows();
  } catch {
    return '';
  }
  const todo = toolchain.actionable(rows);
  if (todo.length === 0) {
    return '';
  }
  const lines = todo.map((row) => {
    const prefix = row.level === 'outdated' ? 'da aggiornare' : 'manca';
    return `- ${row.what} (${prefix}: ${row.detail})\n    ${row.fix}`;
  });
  return `\n\nStrumenti del kit — ${todo.length} da sistemare (nessuno installato in automatico):\n${lines.join('\n')}\nEsegui /fe-kit-doctor per applicarli, o ignora: il kit funziona comunque.`;
}

if (!isConfigured()) {
  context('SessionStart', `frontend-kit è attivo ma il progetto non ha ${CONFIG_FILE}: gli hook stanno usando i default (Angular di versione non dichiarata, pnpm, Jest al 95%). Esegui la skill fe-kit-init per generare la configurazione reale del progetto.${toolchainNotice()}`);
}

const cfg = config();
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

const rows = cfg.subprojects.map((project) => {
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

const multi = cfg.subprojects.length > 1;
const stack = `${cfg.framework.name}${cfg.framework.version ? ` ${cfg.framework.version}` : ''}`;
context('SessionStart', `frontend-kit (${stack}, ${cfg.packageManager}, ${cfg.test.runner} ≥ ${cfg.test.threshold}%)${multi ? ' — workspace multi-repo: usa sempre `git -C <sottoprogetto>`' : ''}\n${rows.join('\n')}${toolchainNotice()}`);
