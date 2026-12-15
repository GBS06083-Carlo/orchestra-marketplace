// Stato del kit stesso e degli strumenti esterni su cui si appoggia: graphify
// (CLI pipx più la skill) e i plugin compagni del marketplace ufficiale.
//
// Rileva soltanto. Nessuna funzione qui installa o aggiorna nulla: i comandi
// vengono proposti a chi legge, che decide se eseguirli. L'hook SessionStart
// stampa il riepilogo, la skill `frontend-kit:doctor` lo esegue su richiesta.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { config, hasConfig, projectDir, resolveProject, TEST_STATE_FILE, TEST_LCOV_FILE } = require('./lib');
const platform = require('./platform');
// Alias: qui sotto `graphify` è già il nome della funzione che ne legge la
// versione, e sono due cose diverse.
const graphLib = require('./graphify');

const PLUGIN_NAME = 'frontend-kit';
// La cartella del plugin in esecuzione: la cache di ~/.claude/plugins quando è
// installato, il sorgente quando lo si esegue dal repo.
const PLUGIN_ROOT = process.env.CLAUDE_PLUGIN_ROOT || path.resolve(__dirname, '..');
const PLUGINS_HOME = path.join(os.homedir(), '.claude', 'plugins');

// La CLI si chiama `graphify`, ma il pacchetto PyPI è `graphifyy`.
const GRAPHIFY_PACKAGE = 'graphifyy';
// La skill è per progetto: `graphify install --project` la scrive in .claude/skills/graphify.
const GRAPHIFY_SKILL_DIR = path.join('.claude', 'skills', 'graphify');
const COMPANION_PLUGINS = [
  {
    name: 'superpowers',
    marketplace: 'claude-plugins-official',
    why: 'brainstorming, sviluppo guidato da subagent, debug sistematico e TDD rosso/verde',
  },
  {
    name: 'claude-code-setup',
    marketplace: 'claude-plugins-official',
    why: 'analizza un progetto e suggerisce hook, skill, agenti e MCP su misura',
  },
  {
    name: 'playwright',
    marketplace: 'claude-plugins-official',
    why: 'pilota un browser reale per verificare in pagina le modifiche UI',
  },
  {
    name: 'kit-status',
    marketplace: 'orchestra-marketplace',
    // Il marketplace è quello da cui il kit stesso è installato: c'è già, serve solo l'install.
    isOwn: true,
    // Cambia l'interfaccia e non le regole: il kit funziona senza, quindi si suggerisce soltanto.
    isOptional: true,
    // Un mod si carica solo dove Claude Code supporta i mod (early access): provato su 2.1.335, non su 2.1.241.
    requires: 'una versione di Claude Code che supporta i mod (provato su 2.1.335)',
    why: 'status line e banda con l\'esito dei test e lo stato degli strumenti del kit',
  },
];

// I due file che record-test-result.js e coverage.js scrivono nel progetto, con
// la barra che git capisce su ogni piattaforma.
const TEST_STATE_FILES = [TEST_STATE_FILE, TEST_LCOV_FILE].map((file) => file.split(path.sep).join('/'));

function sh(command, args, options) {
  try {
    // Su Windows i CLI installati con npm (claude, pnpm, npm) sono shim .cmd, che
    // execFile non avvia senza shell. Gli argomenti sono costanti del kit, non input.
    return execFileSync(command, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: (options && options.timeout) || 5000,
      shell: process.platform === 'win32',
    }).trim();
  } catch {
    return null;
  }
}

// `command -v` e `which` non esistono su cmd/PowerShell: senza un ramo per
// Windows, ogni binario risulterebbe sempre "non installato" su quella
// piattaforma, diagnosi compresa.
function has(command) {
  return platform.hasCommand(command);
}

// Sceglie il comando giusto per la piattaforma corrente. Una stringa pura
// vale per ogni piattaforma (comportamento di sempre, e quello con cui i test
// esistenti già costruiscono le loro fixture); un oggetto `{ default, win32,
// ... }` permette di dire lo stesso comando in parole diverse dove serve —
// Homebrew non esiste su Windows, `winget`/`choco` non esistono altrove.
function platformPick(hint, platform = process.platform) {
  return typeof hint === 'string' ? hint : (hint[platform] || hint.default);
}

// Versione installata e, se la rete risponde in fretta, l'ultima su PyPI.
// `checkRemote` resta false negli hook: una sessione non deve attendere la rete.
function graphify(checkRemote) {
  const installed = (sh('graphify', ['--version']) || '').replace(/^graphify\s+/, '') || null;
  const state = {
    cli: installed,
    pipx: has('pipx'),
    latest: null,
  };

  if (checkRemote && installed) {
    const json = sh('pipx', ['list', '--json'], { timeout: 15000 });
    if (json) {
      try {
        const venvs = JSON.parse(json).venvs || {};
        const meta = venvs[GRAPHIFY_PACKAGE];
        if (meta) {
          state.cli = meta.metadata.main_package.package_version || state.cli;
        }
      } catch {
        // il formato di pipx può cambiare: la versione della CLI basta
      }
    }
    state.latest = latestOnPypi();
  }
  return state;
}

function latestOnPypi() {
  const out = sh('curl', ['-sfL', '--max-time', '8', `https://pypi.org/pypi/${GRAPHIFY_PACKAGE}/json`], { timeout: 12000 });
  if (!out) {
    return null;
  }
  try {
    return JSON.parse(out).info.version || null;
  } catch {
    return null;
  }
}

// Confronto semver numerico: null quando una delle due versioni non è leggibile.
function isOutdated(current, latest) {
  if (!current || !latest) {
    return null;
  }
  const parse = (v) => String(v).split('.').map((n) => parseInt(n, 10) || 0);
  const a = parse(current);
  const b = parse(latest);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if ((a[i] || 0) !== (b[i] || 0)) {
      return (a[i] || 0) < (b[i] || 0);
    }
  }
  return false;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// Impostazioni utente, non di progetto: è dove rtk e caveman registrano i
// propri hook (SessionStart, PreToolUse, ...), a differenza della config del
// kit che vive in .claude/frontend-kit.json dentro il repository.
const GLOBAL_SETTINGS = path.join(os.homedir(), '.claude', 'settings.json');

// Comandi registrati su un evento di hook, appiattiti in un solo elenco: la
// struttura reale è un array di `{ matcher, hooks: [{ command }] }`, ma a chi
// cerca «c'è un hook che fa X» non interessa il raggruppamento.
function globalHookCommands(eventName) {
  const settings = readJson(GLOBAL_SETTINGS) || {};
  const entries = (settings.hooks && settings.hooks[eventName]) || [];
  const commands = [];
  entries.forEach((entry) => {
    (entry.hooks || []).forEach((hook) => {
      if (hook.command) {
        commands.push(hook.command);
      }
    });
  });
  return commands;
}

function manifestVersion(pluginDir) {
  const manifest = readJson(path.join(pluginDir, '.claude-plugin', 'plugin.json'));
  return (manifest && manifest.version) || null;
}

// Stato del kit stesso, su due livelli che si disallineano in modo indipendente:
//
//   sorgente del marketplace  →  copia installata in ~/.claude/plugins/cache
//     ↑ marketplace update             ↑ claude plugin update
//
// Il sorgente è il clone che Claude tiene in ~/.claude/plugins/marketplaces: il
// kit si installa sempre dal marketplace remoto, anche per chi lo sviluppa. Un
// update senza marketplace update reinstalla la stessa versione. Entrambi i salti
// vanno segnalati a parte. `checkRemote` abilita il solo controllo che interroga
// la rete (`git ls-remote`).
function kit(checkRemote) {
  const state = {
    installed: manifestVersion(PLUGIN_ROOT),
    marketplace: null,
    source: null,
    sourceDir: null,
    behindOrigin: null,
  };

  const registry = readJson(path.join(PLUGINS_HOME, 'installed_plugins.json'));
  const key = Object.keys((registry && registry.plugins) || {}).find((id) => id.split('@')[0] === PLUGIN_NAME);
  if (!key) {
    // Kit eseguito dal sorgente senza essere installato: non c'è nulla da confrontare.
    return state;
  }
  state.marketplace = key.split('@')[1] || null;

  const known = readJson(path.join(PLUGINS_HOME, 'known_marketplaces.json')) || {};
  const entry = known[state.marketplace];
  const dir = entry && entry.installLocation;
  if (!dir || !fs.existsSync(dir)) {
    return state;
  }
  state.sourceDir = dir;
  state.source = manifestVersion(path.join(dir, 'plugins', PLUGIN_NAME));

  if (checkRemote) {
    state.behindOrigin = behindOrigin(dir);
  }
  return state;
}

// Commit presenti su origin e non ancora qui. `git ls-remote` legge soltanto:
// non scrive in .git e non tocca il working tree, al contrario di un fetch.
// null quando la risposta non è interpretabile (nessun upstream, rete muta,
// cartella non git): meglio tacere che inventare un aggiornamento.
function behindOrigin(dir) {
  const git = (...args) => sh('git', ['-C', dir, ...args], { timeout: 15000 });
  const upstream = git('rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}');
  if (!upstream || !upstream.includes('/')) {
    return null;
  }
  const remote = upstream.slice(0, upstream.indexOf('/'));
  const branch = upstream.slice(upstream.indexOf('/') + 1);
  const line = git('ls-remote', remote, `refs/heads/${branch}`);
  const sha = line && line.split(/\s+/)[0];
  if (!sha) {
    return null;
  }
  // Commit sconosciuto in locale: è nuovo. Se invece lo conosciamo, è un
  // aggiornamento solo quando non è già incluso in HEAD — altrimenti siamo
  // noi a essere avanti, con lavoro non ancora pushato.
  if (git('cat-file', '-e', `${sha}^{commit}`) === null) {
    return true;
  }
  return sh('git', ['-C', dir, 'merge-base', '--is-ancestor', sha, 'HEAD']) === null;
}

// CLI del forge. Si verifica **solo quella del remoto di questo progetto**:
// chi lavora su GitHub non deve vedersi proporre glab, e chi non usa un forge
// non deve vedere niente. È anche il motivo per cui il kit non dichiara un
// server MCP per GitHub o GitLab in `.mcp.json`: quel file vale per ogni
// progetto che installa il plugin, e un forge è una scelta per progetto.
const FORGES = {
  github: {
    label: 'GitHub',
    cli: 'gh',
    install: { default: 'brew install gh', win32: 'winget install --id GitHub.cli -e --source winget' },
  },
  gitlab: {
    label: 'GitLab',
    cli: 'glab',
    install: { default: 'brew install glab', win32: 'winget install -e --id GLab.GLab' },
  },
};

// Host del remoto, dalle due forme che git accetta: `git@host:gruppo/repo` e
// qualunque URL con schema. Serve a interrogare la CLI sull'istanza giusta.
function remoteHost(url) {
  const scp = /^[^/\s]+@([^:/\s]+):/.exec(url);
  if (scp) {
    return scp[1];
  }
  const schemed = /^[a-z+]+:\/\/(?:[^@/\s]+@)?([^/:\s]+)/i.exec(url);
  return schemed ? schemed[1] : null;
}

function originUrl() {
  return sh('git', ['-C', projectDir(), 'remote', 'get-url', 'origin']) || '';
}

// L'host del remoto riconosce gitlab.com e github.com, ma non un GitLab
// self-hosted su un dominio qualunque (`git.azienda.it`): per quello esiste
// `git.forge` in configurazione, che quando c'è prevale sul rilevamento.
// Qualunque valore non riconosciuto — `"none"` per spegnerlo, o un refuso —
// disattiva il controllo: queste righe sono un promemoria, non una guardia,
// e il costo di un falso silenzio è una CLI da installare a mano.
function forgeName(cfg, url) {
  // Dichiarato, vince sempre: `null` vuol dire «il remoto non è un forge» e non
  // va riscritto dall'URL. Il rilevamento dall'URL vale solo senza dichiarazione.
  const declared = cfg && cfg.git ? cfg.git.forge : undefined;
  if (declared !== undefined) {
    return declared === null ? null : (FORGES[declared] ? declared : null);
  }
  if (/github\.com/i.test(url || '')) {
    return 'github';
  }
  if (/gitlab/i.test(url || '')) {
    return 'gitlab';
  }
  return null;
}

// `checkAuth` interroga la rete: lo fa la diagnosi su richiesta, non l'avvio
// di sessione. Una CLI presente ma non autenticata fallisce in modo diverso da
// una assente, quindi i due stati restano distinti.
//
// L'autenticazione si verifica **sull'host del remoto**, non in generale: sia
// `gh` sia `glab` tengono più istanze nella stessa configurazione ed escono
// con errore se una qualunque di esse non risponde. Chi ha un token scaduto su
// gitlab.com e lavora su un'istanza aziendale e autenticata risulterebbe
// altrimenti «non autenticato» per colpa di un host che non sta usando.
function forge(cfg, checkAuth) {
  const url = originUrl();
  const name = forgeName(cfg, url);
  if (!name) {
    return null;
  }
  const spec = FORGES[name];
  const installed = has(spec.cli);
  const host = remoteHost(url);
  const scope = host ? ['--hostname', host] : [];
  return {
    name,
    ...spec,
    host,
    login: `${spec.cli} auth login${host ? ` --hostname ${host}` : ''}`,
    installed,
    authenticated: installed && checkAuth
      ? sh(spec.cli, ['auth', 'status', ...scope], { timeout: 10000 }) !== null
      : null,
  };
}

// Marcate `scope: 'project'`: dipendono dal remoto del progetto corrente,
// quindi non vanno messe in una cache condivisa fra progetti diversi.
function forgeRows(f) {
  if (!f) {
    return [];
  }
  const what = `${f.cli} (CLI ${f.label})`;
  const why = 'la skill pre-pr la usa per aprire la richiesta di merge e per leggere i branch protetti';
  if (!f.installed) {
    return [{ level: 'missing', scope: 'project', what, detail: why, fix: platformPick(f.install) }];
  }
  const where = f.host ? ` su ${f.host}` : '';
  if (f.authenticated === false) {
    return [{ level: 'missing', scope: 'project', what, detail: `installata, non autenticata${where}`, fix: f.login }];
  }
  return [{ level: 'ok', scope: 'project', what, detail: f.authenticated ? `autenticata${where}` : 'installata', fix: null }];
}

// I git hook di graphify ricostruiscono il grafo dopo commit, checkout, merge e
// rebase. L'hook di sessione del kit copre le modifiche fatte da Claude, ma non
// quelle che arrivano da fuori: un `git pull`, un cambio di branch, un commit
// scritto a mano. Senza i git hook il grafo resta a descrivere un altro branch
// senza che nulla lo segnali.
//
// Si guarda **solo dove un grafo esiste già**: proporli a chi non usa graphify
// sarebbe rumore. Marcate `scope: 'project'` perché dipendono dal repository
// aperto, e la cache della diagnosi è una sola per utente.
function graphifyHookRows(cfg) {
  if (!graphLib.binary()) {
    return [];
  }
  const rows = [];
  ((cfg || config()).subprojects ?? []).forEach((project) => {
    const dir = resolveProject(project);
    const where = project === '.' ? '' : ` ${project}`;
    // Grafo e hook sono una cosa sola: il kit li installa entrambi, quindi
    // mancare dell'uno o dell'altro è un problema da segnalare.
    if (!graphLib.hasGraph(dir)) {
      rows.push({
        level: 'missing',
        scope: 'project',
        what: `graphify (grafo${where})`,
        detail: 'non ancora costruito: va generato con graphify update',
        fix: project === '.' ? 'graphify update .' : `(cd ${project} && graphify update .)`,
      });
    }
    const missing = graphLib.missingGitHooks(dir);
    if (missing === null) {
      return;
    }
    const what = `graphify (git hook${where})`;
    if (missing.length === 0) {
      rows.push({ level: 'ok', scope: 'project', what, detail: 'installati', fix: null });
      return;
    }
    rows.push({
      level: 'missing',
      scope: 'project',
      what,
      detail: `${missing.join(', ')} mancanti: il grafo non si aggiorna dopo ${missing.map((name) => graphLib.GIT_HOOKS[name]).join(', ')}`,
      fix: project === '.' ? 'graphify hook install' : `(cd ${project} && graphify hook install)`,
    });
  });
  return rows;
}

// Le voci duplicate si correggono a mano: `.claude/settings.json` è ignorato da
// git, quindi non c'è un diff da cui ricavare quale tenere. Il kit indica quale.
function hookGuardRows(cfg) {
  const rows = [];
  ((cfg || config()).subprojects ?? []).forEach((project) => {
    const duplicates = graphLib.duplicateHookGuards(resolveProject(project));
    if (duplicates.length === 0) {
      return;
    }
    const where = project === '.' ? '' : ` ${project}`;
    const file = project === '.' ? '.claude/settings.json' : `${project}/.claude/settings.json`;
    rows.push({
      level: 'outdated',
      scope: 'project',
      what: `graphify (hook-guard${where})`,
      detail: `voci duplicate: ${duplicates.map((dup) => `${dup.subcommand} ×${dup.count}`).join(', ')}`,
      fix: `in ${file} lascia una sola voce per sottocomando, quella con il nome nudo \`graphify\``,
    });
  });
  return rows;
}

// Un blocco di `claude plugin list` ha questa forma:
//   ❯ nome@marketplace
//     Status: ✔ enabled | ✘ disabled | ✘ failed to load
//     Error: <motivo>
// Installato non vuol dire attivo né funzionante: un plugin disattivato o che non
// si carica compare comunque nell'elenco, con lo stato in una riga a parte.
const PLUGIN_STATES = [
  { pattern: /failed|error/i, state: 'failed' },
  { pattern: /disabled/i, state: 'disabled' },
];

/**
 * Elenca i plugin installati con il loro stato, leggendo `claude plugin list`.
 * Una voce senza riga Status (CLI più vecchia) vale come attiva.
 * @returns {{name: string, marketplace: string, state: string, error: string|null}[]|null} Le voci, o `null` se il CLI non risponde.
 */
function installedPlugins() {
  const out = sh('claude', ['plugin', 'list'], { timeout: 15000 });
  if (!out) {
    return null;
  }
  const plugins = [];
  out.split('\n').forEach((line) => {
    const header = line.match(/❯\s+([^@\s]+)@(\S+)/);
    if (header) {
      plugins.push({ name: header[1], marketplace: header[2], state: 'enabled', error: null });
      return;
    }
    const current = plugins[plugins.length - 1];
    const status = line.match(/^\s*Status:\s*(.*)$/);
    if (current && status) {
      const found = PLUGIN_STATES.find((candidate) => candidate.pattern.test(status[1]));
      if (found) {
        current.state = found.state;
      }
      return;
    }
    const error = line.match(/^\s*Error:\s*(.*)$/);
    if (current && error) {
      current.error = error[1].trim();
    }
  });
  return plugins;
}

function companions() {
  const installed = installedPlugins();
  return COMPANION_PLUGINS.map((plugin) => {
    if (installed === null) {
      return { ...plugin, installed: null, state: null, error: null };
    }
    const found = installed.find((entry) => entry.name === plugin.name);
    if (!found) {
      return { ...plugin, installed: false, state: 'absent', error: null };
    }
    return { ...plugin, installed: found.state === 'enabled', state: found.state, error: found.error, marketplace: found.marketplace };
  });
}

// rtk e caveman non appartengono al kit: sono strumenti personali che l'utente
// ha installato a sé, per ogni progetto. Si verificano comunque perché cablati
// in ~/.claude/settings.json condizionano ogni sessione, kit compreso — ma a
// differenza di graphify/companions non si installano con `claude plugin`.
const RTK_HOOK_PATTERN = /\brtk\s+hook\s+claude\b/;

function rtkState(checkRemote) {
  const installed = has('rtk');
  const version = installed ? (sh('rtk', ['--version']) || '').replace(/^rtk\s+/, '') || null : null;
  const state = {
    installed,
    version,
    hookInstalled: installed ? globalHookCommands('PreToolUse').some((c) => RTK_HOOK_PATTERN.test(c)) : null,
    latest: null,
  };
  if (checkRemote && installed && has('brew')) {
    const json = sh('brew', ['info', '--json=v2', 'rtk'], { timeout: 15000 });
    if (json) {
      try {
        const formula = (JSON.parse(json).formulae || [])[0];
        state.latest = (formula && formula.versions && formula.versions.stable) || null;
      } catch {
        // formato imprevisto: la versione installata basta comunque
      }
    }
  }
  return state;
}

function rtkRows(state) {
  if (!state.installed) {
    return [{
      level: 'missing',
      what: 'rtk (CLI)',
      detail: 'non installata: filtra l\'output di shell prima che arrivi al modello',
      fix: platformPick({ default: 'brew install rtk', win32: 'winget install rtk-ai.rtk' }),
    }];
  }
  const rows = [];
  const outdated = isOutdated(state.version, state.latest);
  rows.push(outdated === true
    ? {
      level: 'outdated',
      what: 'rtk (CLI)',
      detail: `${state.version} → ${state.latest}`,
      fix: platformPick({ default: 'brew upgrade rtk', win32: 'winget upgrade rtk-ai.rtk' }),
    }
    : { level: 'ok', what: 'rtk (CLI)', detail: state.version, fix: null });

  rows.push(state.hookInstalled
    ? { level: 'ok', what: 'rtk (hook Claude Code)', detail: 'installato', fix: null }
    : {
      level: 'missing',
      what: 'rtk (hook Claude Code)',
      detail: 'nessun hook PreToolUse su Bash: i comandi shell non vengono riscritti verso la CLI compatta',
      fix: 'aggiungi a ~/.claude/settings.json un hook PreToolUse (matcher "Bash", comando "rtk hook claude")',
    });
  return rows;
}

const CAVEMAN_HOOK_PATTERN = /\bcaveman(?:-proxy)?\b/;

function mcpConnected(name) {
  const out = sh('claude', ['mcp', 'list'], { timeout: 15000 });
  if (!out) {
    return null;
  }
  const line = out.split('\n').find((l) => l.trim().startsWith(`${name}:`));
  return line ? /connected/i.test(line) : false;
}

// Nessun parametro `checkRemote`: tutto qui è locale (binari su disco, hook in
// un file, `claude mcp list` legge la configurazione, non la rete).
function cavemanState() {
  const cliInstalled = has('caveman');
  const state = { cliInstalled, version: null, ready: null, hooksInstalled: null, mcpConnected: null };
  if (!cliInstalled) {
    return state;
  }

  const versionOut = sh('caveman', ['version'], { timeout: 8000 });
  if (versionOut) {
    try {
      state.version = JSON.parse(versionOut).version || null;
    } catch {
      // output inatteso: si procede senza numero di versione
    }
  }

  const setupOut = sh('caveman', ['setup', '--json'], { timeout: 8000 });
  if (setupOut) {
    try {
      state.ready = JSON.parse(setupOut).ready === true;
    } catch {
      // formato imprevisto: si lascia `ready` sconosciuto
    }
  }

  state.hooksInstalled = globalHookCommands('PreToolUse').some((c) => CAVEMAN_HOOK_PATTERN.test(c));
  state.mcpConnected = mcpConnected('caveman');
  return state;
}

function cavemanRows(state) {
  if (!state.cliInstalled) {
    return [{
      level: 'missing',
      what: 'caveman (CLI)',
      detail: 'non installata: comprime output e memoria prima che arrivino al modello',
      fix: 'npm install -g @caveman-ai/cli',
    }];
  }

  const rows = [{ level: 'ok', what: 'caveman (CLI)', detail: state.version || 'installata', fix: null }];

  if (state.ready === false) {
    rows.push({
      level: 'missing',
      what: 'caveman (binari locali)',
      detail: 'uno o più binari compagni mancano (proxy, engine, mcp, cavemem)',
      fix: 'caveman setup --install',
    });
  } else if (state.ready === true) {
    rows.push({ level: 'ok', what: 'caveman (binari locali)', detail: 'presenti', fix: null });
  }

  rows.push(state.hooksInstalled
    ? { level: 'ok', what: 'caveman (hook Claude Code)', detail: 'installati', fix: null }
    : {
      level: 'missing',
      what: 'caveman (hook Claude Code)',
      detail: 'nessun hook di compressione registrato',
      fix: 'caveman hooks install claude',
    });

  if (state.mcpConnected === false) {
    rows.push({
      level: 'missing',
      what: 'caveman (MCP)',
      detail: 'server non registrato o non connesso',
      fix: 'caveman mcp install claude --server caveman',
    });
  } else if (state.mcpConnected === true) {
    rows.push({ level: 'ok', what: 'caveman (MCP)', detail: 'connesso', fix: null });
  }

  return rows;
}

// Le righe sul kit stesso. Vengono per prime: un kit indietro spiega anche
// perché una regola o una skill attesa non si comporta come documentato.
function kitRows(k) {
  const rows = [];
  if (!k.installed) {
    return rows;
  }

  if (k.source && isOutdated(k.installed, k.source) === true) {
    rows.push({
      level: 'outdated',
      what: 'frontend-kit (installato)',
      detail: `${k.installed} → ${k.source} già nel sorgente`,
      fix: `claude plugin update ${PLUGIN_NAME}${k.marketplace ? `@${k.marketplace}` : ''}`,
    });
  } else {
    rows.push({ level: 'ok', what: 'frontend-kit (installato)', detail: k.installed, fix: null });
  }

  if (k.behindOrigin === true) {
    rows.push({
      level: 'outdated',
      what: 'frontend-kit (sorgente)',
      detail: 'commit su origin non ancora scaricati',
      fix: `claude plugin marketplace update ${k.marketplace}`,
    });
  }
  return rows;
}

// Versione della skill graphify installata in una cartella di progetto, `presente`
// se non dichiara la versione, null se manca. La skill è una copia versionata:
// un upgrade della CLI non la riallinea da sola, e una skill vecchia descrive
// comandi che non esistono più.
function graphifySkill(dir) {
  const skillDir = path.join(dir, GRAPHIFY_SKILL_DIR);
  if (!fs.existsSync(path.join(skillDir, 'SKILL.md'))) {
    return null;
  }
  const versionFile = path.join(skillDir, '.graphify_version');
  const version = fs.existsSync(versionFile) ? fs.readFileSync(versionFile, 'utf8').trim() : '';
  return version || 'presente';
}

// Una riga per sottoprogetto, come quelle dei git hook: la skill vive nel
// repository, quindi in un workspace multi-repo ogni sottoprogetto ha la sua.
// Marcate `scope: 'project'` perché un riallineo cambia i file del repository e
// non le versioni della macchina: la cache non se ne accorge, e va ricalcolata
// a ogni avvio come quella dei git hook.
function graphifySkillRows(cli, cfg) {
  const rows = [];
  (cfg.subprojects ?? []).forEach((project) => {
    const dir = resolveProject(project);
    const where = project === '.' ? '' : ` ${project}`;
    const what = `graphify (skill${where})`;
    const fix = project === '.'
      ? 'graphify install --project --platform claude'
      : `(cd ${project} && graphify install --project --platform claude)`;
    const skill = graphifySkill(dir);
    if (!skill) {
      rows.push({
        level: 'missing',
        scope: 'project',
        what,
        detail: `assente da ${path.join(dir, GRAPHIFY_SKILL_DIR)}`,
        fix,
      });
    } else if (cli && skill !== 'presente' && skill !== cli) {
      rows.push({ level: 'outdated', scope: 'project', what, detail: `${skill}, disallineata dalla CLI ${cli}`, fix });
    } else {
      rows.push({ level: 'ok', scope: 'project', what, detail: skill, fix: null });
    }
  });
  return rows;
}

// Righe di diagnosi: ognuna dice cosa manca e con quale comando si risolve.
// `remote` abilita il controllo degli aggiornamenti, che richiede rete.
// Dettaglio e comando di ogni stato di un plugin compagno. Un plugin facoltativo
// (`isOptional`) è solo suggerito qualunque sia lo stato; gli altri sono mancanti.
const COMPANION_STATES = {
  absent: (plugin) => {
    let fix = `claude plugin marketplace add ${plugin.marketplace} && claude plugin install ${plugin.name}@${plugin.marketplace}`;
    if (plugin.isOwn) {
      fix = `claude plugin install ${plugin.name}@${plugin.marketplace}`;
    }
    return { detail: plugin.why, fix };
  },
  disabled: (plugin) => ({
    detail: 'installato ma disattivato',
    fix: `claude plugin enable ${plugin.name}@${plugin.marketplace}`,
  }),
  failed: (plugin) => {
    let detail = `installato ma non si carica: ${plugin.error ?? 'motivo non indicato'}`;
    if (plugin.requires) {
      detail += `. Richiede ${plugin.requires}`;
    }
    return { detail, fix: `claude plugin update ${plugin.name}@${plugin.marketplace}` };
  },
};

/**
 * Riga di diagnosi di un plugin compagno, secondo il suo stato reale.
 * @param {object} plugin Voce di `companions()`.
 * @returns {object} La riga: `ok` se attivo, `unknown` se il CLI non risponde, altrimenti `missing` o `suggested` con il comando.
 */
function companionRow(plugin) {
  if (plugin.state === null) {
    return { level: 'unknown', what: plugin.name, detail: 'stato non verificabile', fix: null };
  }
  if (plugin.state === 'enabled') {
    return { level: 'ok', what: plugin.name, detail: 'installato', fix: null };
  }
  let level = 'missing';
  if (plugin.isOptional) {
    level = 'suggested';
  }
  return { level, what: plugin.name, ...COMPANION_STATES[plugin.state](plugin) };
}

function diagnose(remote) {
  const g = graphify(remote);
  const rows = kitRows(kit(remote)).concat(forgeRows(forge(config(), remote)));

  if (!g.cli) {
    rows.push({
      level: 'missing',
      what: 'graphify (CLI)',
      detail: 'non installata',
      fix: g.pipx
        ? `pipx install ${GRAPHIFY_PACKAGE}`
        : platformPick({
          default: `brew install pipx && pipx ensurepath && pipx install ${GRAPHIFY_PACKAGE}`,
          win32: `py -m pip install --user pipx && py -m pipx ensurepath && pipx install ${GRAPHIFY_PACKAGE}`,
        }),
    });
  } else {
    const outdated = isOutdated(g.cli, g.latest);
    if (outdated === true) {
      rows.push({
        level: 'outdated',
        what: 'graphify (CLI)',
        detail: `${g.cli} → ${g.latest}`,
        fix: `pipx upgrade ${GRAPHIFY_PACKAGE}`,
      });
    } else {
      rows.push({ level: 'ok', what: 'graphify (CLI)', detail: g.cli, fix: null });
    }
  }

  graphifySkillRows(g.cli, config()).forEach((row) => rows.push(row));
  graphifyHookRows(config()).forEach((row) => rows.push(row));
  hookGuardRows(config()).forEach((row) => rows.push(row));
  testStateIgnoreRows().forEach((row) => rows.push(row));
  coverageReporterRows().forEach((row) => rows.push(row));

  rtkRows(rtkState(remote)).forEach((row) => rows.push(row));
  cavemanRows(cavemanState()).forEach((row) => rows.push(row));

  companions().forEach((plugin) => {
    rows.push(companionRow(plugin));
  });

  return rows;
}

// Il file con l'esito dell'ultima corsa dei test cambia a ogni esecuzione: se git
// non lo ignora compare in `git status` e, avendo una data successiva alla
// corsa, rende ogni esito "vecchio" per il mod kit-status. `init` aggiunge le
// righe ai progetti nuovi, quelli già innestati prima non le hanno.
// Marcata `scope: 'project'`: dipende dal .gitignore del progetto corrente.
/**
 * Verifica che git ignori i due file di stato dei test del progetto corrente.
 * @returns {object[]} Una riga da sistemare con il comando che aggiunge le righe, o `[]` se sono ignorati o il progetto non è un repository git.
 */
function testStateIgnoreRows() {
  let isMissing = false;
  for (const file of TEST_STATE_FILES) {
    try {
      execFileSync('git', ['check-ignore', '-q', file], { cwd: projectDir(), stdio: 'ignore', timeout: 5000 });
    } catch (error) {
      // 1: non ignorato. Qualunque altro esito (128: non è un repository, git assente) non è un nostro problema.
      if (error.status !== 1) {
        return [];
      }
      isMissing = true;
    }
  }
  if (!isMissing) {
    return [];
  }
  return [{
    level: 'missing',
    scope: 'project',
    what: 'frontend-kit (.gitignore, file di stato)',
    detail: 'git non ignora il file con l\'esito dei test: compare in git status e rende ogni esito "vecchio"',
    fix: `node -e "require('fs').appendFileSync('.gitignore', '\\n${TEST_STATE_FILES.join('\\n')}\\n')"`,
  }];
}

const COVERAGE_CONFIG_FILES = {
  vitest: ['vitest.config.ts', 'vitest.config.mts', 'vitest.config.js', 'vitest.config.mjs', 'vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs'],
  jest: ['jest.config.ts', 'jest.config.js', 'jest.config.mjs', 'jest.config.cjs'],
};
const COVERAGE_REPORTER_KEYS = { vitest: 'coverage.reporter', jest: 'coverageReporters' };
const ANGULAR_CONFIG_FILE = 'angular.json';
const ANGULAR_REPORTER_KEY = 'coverageReporters';

/**
 * Dice se la config dichiara `lcov` come reporter della coverage.
 * Non basta che la parola compaia: si tolgono i commenti e si cerca dentro la chiave dei reporter,
 * in forma di stringa o di elenco (anche con coppie `['lcov', {...}]`). La chiave può essere
 * tra apici, come in `angular.json`.
 * @param {string} key Chiave dei reporter, anche puntata (`coverage.reporter`: conta l'ultimo segmento).
 * @param {string} text Contenuto del file di config.
 * @returns {boolean} `true` se un reporter `lcov` o `lcovonly` è dichiarato.
 */
function declaresLcovReporter(key, text) {
  const code = text.replace(/\/\*[\s\S]*?\*\/|(^|[^:'"`])\/\/.*$/gm, '$1');
  const name = key.split('.').pop();
  const value = String.raw`(?:['"\x60]lcov(?:only)?['"\x60]|\[(?:[^\[\]]|\[[^\]]*\])*\])`;
  const declaration = new RegExp(String.raw`\b${name}['"]?\s*[:=]\s*(${value})`, 'g');
  for (const match of code.matchAll(declaration)) {
    if (/['"\x60]lcov(?:only)?['"\x60]/.test(match[1])) {
      return true;
    }
  }
  return false;
}

/**
 * Trova il file che decide i reporter della coverage in una cartella. Con il builder
 * Angular (`@angular/build:unit-test`) contano i `coverageReporters` di `angular.json`,
 * che prevalgono sulla config del runner; altrimenti il primo file di config del runner.
 * @param {string} runner `vitest` o `jest`.
 * @param {string} dir Cartella del progetto o del sottoprogetto.
 * @returns {{name: string, key: string, text: string}|null} File, chiave e contenuto, o `null` se non c'è nulla da leggere.
 */
function coverageSource(runner, dir) {
  const read = (name) => {
    try {
      return fs.readFileSync(path.join(dir, name), 'utf8');
    } catch {
      return null;
    }
  };
  const angular = read(ANGULAR_CONFIG_FILE);
  if (angular !== null && angular.includes(`"${ANGULAR_REPORTER_KEY}"`)) {
    return { name: ANGULAR_CONFIG_FILE, key: ANGULAR_REPORTER_KEY, text: angular };
  }
  for (const name of COVERAGE_CONFIG_FILES[runner] ?? []) {
    const text = read(name);
    if (text !== null) {
      return { name, key: COVERAGE_REPORTER_KEYS[runner], text };
    }
  }
  return null;
}

/**
 * Verifica che la config dei test di ogni sottoprogetto produca la coverage in formato lcov.
 * Senza, il mod kit-status mostra solo l'esito dei test e mai le percentuali.
 * Tace per un sottoprogetto se il runner non è Vitest o Jest o se non c'è un file di config da leggere:
 * non si può dire dove aggiungere il reporter.
 * @returns {object[]} Una riga suggerita per ogni sottoprogetto senza `lcov`, con la modifica da fare.
 */
function coverageReporterRows() {
  const rootConfig = config();
  const rows = [];
  (rootConfig.subprojects ?? ['.']).forEach((project) => {
    const dir = resolveProject(project);
    let cfg = rootConfig;
    if (project !== '.' && hasConfig(dir)) {
      cfg = config(dir);
    }
    const runner = cfg.test?.runner;
    const source = coverageSource(runner, dir);
    if (source === null || declaresLcovReporter(source.key, source.text)) {
      return;
    }
    let where = '';
    if (project !== '.') {
      where = ` ${project}`;
    }
    const fix = `aggiungi 'lcov' a ${source.key} in ${source.name} (es. ['html', 'text', 'lcov'])`;
    let command = fix;
    if (project !== '.') {
      command = `in ${project}: ${fix}`;
    }
    rows.push({
      level: 'suggested',
      scope: 'project',
      what: `frontend-kit (coverage lcov${where})`,
      detail: `${source.name} non produce l'lcov: la barra di kit-status non mostrerà la coverage`,
      fix: command,
    });
  });
  return rows;
}

// Le righe da sistemare perché il kit sia pronto. I suggeriti (`level: 'suggested'`)
// hanno un comando ma sono facoltativi: non entrano qui, né nell'avviso di sessione.
function actionable(rows) {
  return rows.filter((row) => row.fix && row.level !== 'suggested');
}

function suggestions(rows) {
  return rows.filter((row) => row.fix && row.level === 'suggested');
}

/**
 * Testo di chiusura della diagnosi: cosa resta da sistemare e, a parte, cosa è solo suggerito.
 * @param {object[]} rows Righe di `diagnose`.
 * @returns {string} Il verdetto, terminato da un a capo.
 */
function verdict(rows) {
  const todo = actionable(rows);
  let text = '\nNulla da fare.\n';
  if (todo.length > 0) {
    text = `\n${todo.length} da sistemare. Il kit non è pronto finché i tool obbligatori non sono a posto: /frontend-kit:doctor li installa; le autenticazioni le lancia l'utente con \`!\`.\n`;
  }
  const suggested = suggestions(rows);
  if (suggested.length > 0) {
    text += `\n${suggested.length} suggeriti, facoltativi (○): ${suggested.map((row) => row.what).join(', ')}. Non bloccano il kit.\n`;
  }
  return text;
}

// Cache dei controlli: la scrive l'avvio di sessione (in background) e la
// scrive il doctor a fine diagnosi, così il banner di `kit-status` e l'avviso
// di sessione smettono di proporre ciò che il doctor ha appena sistemato.
const CACHE_DIR = path.join(os.homedir(), '.cache', 'frontend-kit');
const CACHE_FILE = path.join(CACHE_DIR, 'toolchain.json');

// Scrittura atomica: chi legge non vede mai un file a metà.
function saveCache(rows) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const tmp = `${CACHE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ at: Date.now(), versions: localVersions(), rows }));
  fs.renameSync(tmp, CACHE_FILE);
}

// Versioni installate in locale, senza rete: servono a capire se la cache dei
// controlli descrive ancora la macchina. Un upgrade fatto dopo il calcolo le cambia.
function localVersions() {
  const cli = (command) => (sh(command, ['--version']) || '').replace(new RegExp('^' + command + '\\s+'), '') || null;
  return { plugin: manifestVersion(PLUGIN_ROOT), graphify: cli('graphify'), rtk: cli('rtk') };
}

module.exports = {
  localVersions,
  CACHE_DIR,
  CACHE_FILE,
  saveCache,
  graphifySkillRows,
  PLUGIN_NAME,
  PLUGIN_ROOT,
  GRAPHIFY_PACKAGE,
  COMPANION_PLUGINS,
  testStateIgnoreRows,
  coverageReporterRows,
  suggestions,
  verdict,
  kit,
  kitRows,
  behindOrigin,
  FORGES,
  forgeName,
  forge,
  forgeRows,
  remoteHost,
  graphify,
  graphifyHookRows,
  hookGuardRows,
  isOutdated,
  companions,
  globalHookCommands,
  rtkState,
  rtkRows,
  cavemanState,
  cavemanRows,
  diagnose,
  actionable,
  has,
  platformPick,
};
