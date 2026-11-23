// Automazione di graphify: dove sta il binario, dove sta il grafo di un
// progetto, come si rigenera e come si toglie da dentro ciò che al progetto
// non appartiene.
//
// Il kit non costruisce un grafo di sua iniziativa — `graphify update` è una
// scelta di chi lavora, e su un repository grande costa — ma dove un grafo
// esiste lo tiene allineato: un grafo fermo a ieri è peggio di nessun grafo,
// perché le analisi che ci si appoggiano sembrano aggiornate e non lo sono.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const platform = require('./platform');
const { config, projectOf, resolveProject, escapeRegExp } = require('./lib');

const OUT_DIR = 'graphify-out';
const LOCK = '.frontend-kit-refresh.lock';
// I rebuild completi di un repository grande si misurano in minuti: il cap
// serve a non lasciare un processo appeso per sempre, non a interromperne uno
// che sta ancora lavorando.
const TIMEOUT = 10 * 60 * 1000;

// Hook che `graphify hook install` scrive nel repository, con il momento in cui
// ciascuno rigenera il grafo: la diagnosi nomina quello, non il nome dell'hook,
// perché è lì che si vede cosa si sta perdendo. Il merge driver che `hook
// install` registra insieme a loro non è un hook e non si legge da `.git/hooks`.
const GIT_HOOKS = {
  'post-commit': 'un commit',
  'post-checkout': 'un cambio di branch',
  'post-merge': 'un merge',
  'post-rewrite': 'un rebase',
};

let resolved;

// Il PATH di un hook è quello del processo che ha avviato Claude Code, non
// quello di una shell di login: su macOS un'app aperta dal Finder non ha
// `~/.local/bin`, dove pipx mette i suoi binari. Quindi dopo `which` si guarda
// anche lì, invece di concludere che graphify non è installata.
function binary() {
  if (resolved !== undefined) {
    return resolved;
  }
  const candidates = [platform.locate('graphify'), ...platform.fallbacks('graphify')].filter(Boolean);
  resolved = candidates.find((candidate) => fs.existsSync(candidate)) || null;
  return resolved;
}

function graphFile(dir) {
  return path.join(dir, OUT_DIR, 'graph.json');
}

function hasGraph(dir) {
  return fs.existsSync(graphFile(dir));
}

function log() {
  return path.join(os.homedir(), '.cache', 'frontend-kit', 'graphify-rebuild.log');
}

function run(dir, args) {
  const bin = binary();
  if (!bin) {
    return { ok: false, error: 'graphify non è installata' };
  }
  try {
    const stdout = execFileSync(bin, args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: TIMEOUT,
      env: {
        ...process.env,
        // Il clustering di networkx itera insiemi con chiavi stringa, il cui
        // ordine è randomizzato per processo: senza seme fisso le community
        // cambiano a ogni rebuild anche a codice immutato, e il diff di
        // graphify-out/ diventa illeggibile. È lo stesso seme che graphify
        // pinna nei propri git hook.
        PYTHONHASHSEED: '0',
        // Una copia datata del grafo a ogni rigenerazione, con l'hook che
        // scatta a ogni Edit, riempie il repository di file che nessuno
        // rilegge: la cronologia del grafo è già nei commit.
        GRAPHIFY_NO_BACKUP: '1',
      },
    });
    return { ok: true, stdout: stdout || '' };
  } catch (error) {
    const detail = (error.stderr || error.stdout || error.message || '').toString().trim();
    return { ok: false, error: detail || 'graphify è uscita con errore' };
  }
}

// Toglie dal grafo i nodi che non appartengono al progetto: quelli senza
// `source_file` e quelli il cui file non esiste — stub `ref_*` delle librerie
// esterne, decoratori del framework, codice cancellato da un refactor.
// graphify non ha un'opzione per escluderli, e lasciarli dentro non è neutro:
// gonfiano le community e accorciano i cammini passando da nodi che nel
// progetto non esistono. Restituisce quanti nodi ha rimosso.
function prune(dir) {
  const file = graphFile(dir);
  let graph;
  try {
    graph = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return 0;
  }
  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.links)) {
    return 0;
  }

  const drop = new Set(
    graph.nodes
      .filter((node) => !node.source_file || !fs.existsSync(path.resolve(dir, node.source_file)))
      .map((node) => node.id),
  );
  if (drop.size === 0) {
    return 0;
  }

  // Gli estremi di un arco sono l'id del nodo, ma dopo un passaggio in d3
  // possono essere il nodo stesso: leggerli in un modo solo perderebbe archi.
  const endpoint = (value) => (value && typeof value === 'object' ? value.id : value);
  graph.nodes = graph.nodes.filter((node) => !drop.has(node.id));
  graph.links = graph.links.filter((link) => !drop.has(endpoint(link.source)) && !drop.has(endpoint(link.target)));
  fs.writeFileSync(file, JSON.stringify(graph));
  return drop.size;
}

// Due `graphify update` concorrenti sullo stesso `graph.json` si sovrascrivono
// a vicenda, e l'hook scatta a ogni Edit: senza lock una raffica di modifiche
// lascia un grafo scritto a metà da due processi. Il lock contiene il pid, così
// quello lasciato indietro da un processo ucciso non blocca per sempre i
// rebuild successivi.
function withLock(dir, fn) {
  const lock = path.join(dir, OUT_DIR, LOCK);
  if (fs.existsSync(lock)) {
    const pid = parseInt(fs.readFileSync(lock, 'utf8'), 10);
    if (Number.isFinite(pid) && alive(pid)) {
      return null;
    }
  }
  try {
    fs.writeFileSync(lock, String(process.pid));
  } catch {
    return null;
  }
  try {
    return fn();
  } finally {
    try {
      fs.unlinkSync(lock);
    } catch {
      // un lock non rimovibile scade al prossimo controllo sul pid
    }
  }
}

// `kill(pid, 0)` non invia nulla: verifica solo che il processo esista.
// `EPERM` significa che esiste ma è di un altro utente, quindi è vivo.
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

// Rigenera il grafo di un progetto.
//
// `fast` è la modalità dell'hook: sola riestrazione, senza clustering. È quella
// che tiene il grafo al passo con le modifiche senza far pagare a ogni Edit
// una riclusterizzazione dell'intero progetto.
//
// Senza `fast` il giro è completo: riestrazione forzata, potatura, e solo
// allora il clustering — in quest'ordine di proposito, perché le community
// vanno calcolate sul grafo già ripulito. `--no-label` lascia i nomi
// segnaposto: dare un nome alle community chiama un LLM, e non è una cosa da
// fare di nascosto dentro un refresh.
//
// Restituisce null quando un altro rebuild è in corso.
function refresh(dir, options) {
  const fast = Boolean(options && options.fast);
  return withLock(dir, () => {
    const update = run(dir, fast ? ['update', '.', '--no-cluster'] : ['update', '.', '--force']);
    if (!update.ok) {
      return { ok: false, pruned: 0, error: update.error };
    }
    pruneBackups(dir, config().graphify?.keepVersions);
    pruneLog(config().graphify?.logLines);
    if (fast) {
      return { ok: true, pruned: 0, error: null };
    }
    const pruned = prune(dir);
    const cluster = run(dir, ['cluster-only', '.', '--no-label']);
    return { ok: cluster.ok, pruned, error: cluster.ok ? null : cluster.error };
  });
}

// graphify copia il grafo in `graphify-out/YYYY-MM-DD/` una volta al giorno
// (export.py) e non ne cancella mai nessuna. Il funzionamento usa solo
// `graph.json` e la cache: le copie datate servono a chi le guarda a mano, e
// senza un limite crescono per sempre. Si tengono le ultime `keep`, cioè le
// più recenti per data. Senza un intero positivo non si cancella niente.
const DATED_BACKUP = /^\d{4}-\d{2}-\d{2}$/;

function pruneBackups(dir, keep) {
  if (!Number.isInteger(keep) || keep < 1) {
    return [];
  }
  const out = path.join(dir, OUT_DIR);
  if (!fs.existsSync(out)) {
    return [];
  }
  const stale = fs.readdirSync(out, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && DATED_BACKUP.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse()
    .slice(keep);
  stale.forEach((name) => fs.rmSync(path.join(out, name), { recursive: true, force: true }));
  return stale;
}

// Il log delle ricostruzioni in background (`graphify-rebuild.log`) lo scrivono
// gli hook git di graphify e cresce senza limiti. È diagnostico: si tengono
// solo le ultime `keep` righe. Restituisce quante righe sono state tolte.
function rebuildLogPath() {
  return process.env.GRAPHIFY_REBUILD_LOG || path.join(os.homedir(), '.cache', 'graphify-rebuild.log');
}

function pruneLog(keep, file = rebuildLogPath()) {
  if (!Number.isInteger(keep) || keep < 1 || !fs.existsSync(file)) {
    return 0;
  }
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const body = lines[lines.length - 1] === '' ? lines.slice(0, -1) : lines;
  if (body.length <= keep) {
    return 0;
  }
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${body.slice(-keep).join('\n')}\n`);
  fs.renameSync(tmp, file);
  return body.length - keep;
}

// Il sottoprogetto il cui grafo va riestratto dopo una modifica a `filePath`,
// o null quando non c'è nulla da fare:
//
//   - il file non esiste più, o sta fuori dai sottoprogetti dichiarati;
//   - è un file generato, che graphify non indicizza;
//   - è il grafo stesso: riestrarre perché il grafo è cambiato è un ciclo;
//   - il progetto un grafo non ce l'ha — il kit tiene allineato un grafo che
//     esiste, non ne costruisce uno al posto di chi lavora.
function targetOf(filePath, cfg) {
  if (!filePath || !fs.existsSync(filePath)) {
    return null;
  }
  const settings = cfg || config();
  const skip = (settings.generated ?? []).concat(OUT_DIR).map(escapeRegExp).join('|');
  // La regex ragiona in `/`: su Windows i path usano `\`, quindi si
  // normalizzano i separatori prima del confronto invece di duplicare la
  // regex per ogni piattaforma.
  const normalized = filePath.split(path.sep).join('/');
  if (new RegExp(`(?:^|/)(?:${skip})/`).test(normalized)) {
    return null;
  }
  const project = projectOf(filePath, settings);
  if (!project || !hasGraph(resolveProject(project))) {
    return null;
  }
  return project;
}

// Hook di graphify mancanti nel repository. null quando non c'è un repository
// su cui installarli, o quando `.git` è un file — worktree e submodule tengono
// gli hook altrove, e dedurre dove sbaglierebbe in silenzio.
//
// Si legge il contenuto dei file invece di chiamare `graphify hook status`:
// questa diagnosi gira all'avvio di ogni sessione, e un processo Python per
// sottoprogetto costerebbe più dell'informazione che dà. Il marcatore è il
// nome stesso, che `graphify hook install` scrive nel blocco delimitato di
// ogni hook che installa.
function missingGitHooks(dir) {
  const gitDir = path.join(dir, '.git');
  try {
    if (!fs.statSync(gitDir).isDirectory()) {
      return null;
    }
  } catch {
    return null;
  }
  return Object.keys(GIT_HOOKS).filter((name) => {
    try {
      return !fs.readFileSync(path.join(gitDir, 'hooks', name), 'utf8').includes('graphify');
    } catch {
      return true;
    }
  });
}

// Il comando `graphify hook-guard <sottocomando>` finisce più volte in
// settings.json quando lo si installa con nomi diversi (nudo o con percorso
// assoluto): Claude lo lancerebbe due volte a ogni chiamata.
const HOOK_GUARD = /\bgraphify(?:\.exe)?\s+hook-guard\s+(\S+)/;

function duplicateHookGuards(dir) {
  let settings;
  try {
    settings = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'settings.json'), 'utf8'));
  } catch {
    return [];
  }
  const counts = new Map();
  Object.values(settings?.hooks ?? {}).forEach((groups) => {
    (Array.isArray(groups) ? groups : []).forEach((group) => {
      (group?.hooks ?? []).forEach((hook) => {
        const match = HOOK_GUARD.exec(hook?.command ?? '');
        if (match) {
          counts.set(match[1], (counts.get(match[1]) ?? 0) + 1);
        }
      });
    });
  });
  return [...counts].filter(([, count]) => count > 1).map(([subcommand, count]) => ({ subcommand, count }));
}

module.exports = {
  OUT_DIR,
  GIT_HOOKS,
  binary,
  graphFile,
  hasGraph,
  log,
  run,
  prune,
  withLock,
  refresh,
  pruneBackups,
  pruneLog,
  targetOf,
  missingGitHooks,
  duplicateHookGuards,
};
