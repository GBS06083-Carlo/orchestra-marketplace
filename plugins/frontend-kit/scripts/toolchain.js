// Stato del kit stesso e degli strumenti esterni su cui si appoggia: graphify
// (CLI pipx più la skill) e i plugin compagni del marketplace ufficiale.
//
// Rileva soltanto. Nessuna funzione qui installa o aggiorna nulla: i comandi
// vengono proposti a chi legge, che decide se eseguirli. L'hook SessionStart
// stampa il riepilogo, la skill `fe-kit-doctor` lo esegue su richiesta.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const PLUGIN_NAME = 'frontend-kit';
// La cartella del plugin in esecuzione: la cache di ~/.claude/plugins quando è
// installato, il sorgente quando lo si esegue dal repo.
const PLUGIN_ROOT = process.env.CLAUDE_PLUGIN_ROOT || path.resolve(__dirname, '..');
const PLUGINS_HOME = path.join(os.homedir(), '.claude', 'plugins');

// La CLI si chiama `graphify`, ma il pacchetto PyPI è `graphifyy`.
const GRAPHIFY_PACKAGE = 'graphifyy';
const GRAPHIFY_SKILL = path.join(os.homedir(), '.claude', 'skills', 'graphify');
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
];

function sh(command, args, options) {
  try {
    return execFileSync(command, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: (options && options.timeout) || 5000,
    }).trim();
  } catch {
    return null;
  }
}

function has(command) {
  return sh('command', ['-v', command]) !== null || sh('which', [command]) !== null;
}

// Versione installata e, se la rete risponde in fretta, l'ultima su PyPI.
// `checkRemote` resta false negli hook: una sessione non deve attendere la rete.
function graphify(checkRemote) {
  const installed = (sh('graphify', ['--version']) || '').replace(/^graphify\s+/, '') || null;
  const skillVersionFile = path.join(GRAPHIFY_SKILL, '.graphify_version');
  const skillVersion = fs.existsSync(skillVersionFile)
    ? fs.readFileSync(skillVersionFile, 'utf8').trim()
    : null;
  const state = {
    cli: installed,
    skill: fs.existsSync(path.join(GRAPHIFY_SKILL, 'SKILL.md')) ? skillVersion || 'presente' : null,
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

function manifestVersion(pluginDir) {
  const manifest = readJson(path.join(pluginDir, '.claude-plugin', 'plugin.json'));
  return (manifest && manifest.version) || null;
}

// Stato del kit stesso, su due livelli che si disallineano in modo indipendente:
//
//   sorgente del marketplace  →  copia installata in ~/.claude/plugins/cache
//        ↑ git pull                      ↑ claude plugin update
//
// Un `git pull` senza update lascia la cache vecchia; un update senza pull
// reinstalla la stessa versione. Entrambi i salti vanno segnalati a parte.
// `checkRemote` abilita il solo controllo che interroga la rete (`git ls-remote`).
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

function installedPlugins() {
  const out = sh('claude', ['plugin', 'list'], { timeout: 15000 });
  if (!out) {
    return null;
  }
  return out
    .split('\n')
    .map((line) => (line.match(/❯\s+([^@\s]+)@/) || [])[1])
    .filter(Boolean);
}

function companions() {
  const installed = installedPlugins();
  return COMPANION_PLUGINS.map((plugin) => ({
    ...plugin,
    installed: installed === null ? null : installed.includes(plugin.name),
  }));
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
      fix: `git -C ${k.sourceDir} pull`,
    });
  }
  return rows;
}

// Righe di diagnosi: ognuna dice cosa manca e con quale comando si risolve.
// `remote` abilita il controllo degli aggiornamenti, che richiede rete.
function diagnose(remote) {
  const g = graphify(remote);
  const rows = kitRows(kit(remote));

  if (!g.cli) {
    rows.push({
      level: 'missing',
      what: 'graphify (CLI)',
      detail: 'non installata',
      fix: g.pipx
        ? `pipx install ${GRAPHIFY_PACKAGE}`
        : `brew install pipx && pipx ensurepath && pipx install ${GRAPHIFY_PACKAGE}`,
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

  if (!g.skill) {
    rows.push({
      level: 'missing',
      what: 'graphify (skill)',
      detail: `assente da ${GRAPHIFY_SKILL}`,
      fix: 'graphify install --platform claude',
    });
  } else if (g.cli && g.skill !== 'presente' && g.skill !== g.cli) {
    // La skill è una copia versionata: un upgrade della CLI non la riallinea
    // da solo, e una skill vecchia descrive comandi che non esistono più.
    rows.push({
      level: 'outdated',
      what: 'graphify (skill)',
      detail: `${g.skill}, disallineata dalla CLI ${g.cli}`,
      fix: 'graphify install --platform claude',
    });
  } else {
    rows.push({ level: 'ok', what: 'graphify (skill)', detail: g.skill, fix: null });
  }

  companions().forEach((plugin) => {
    if (plugin.installed === null) {
      rows.push({ level: 'unknown', what: plugin.name, detail: 'stato non verificabile', fix: null });
    } else if (plugin.installed) {
      rows.push({ level: 'ok', what: plugin.name, detail: 'installato', fix: null });
    } else {
      rows.push({
        level: 'missing',
        what: plugin.name,
        detail: plugin.why,
        fix: `claude plugin marketplace add ${plugin.marketplace} && claude plugin install ${plugin.name}@${plugin.marketplace}`,
      });
    }
  });

  return rows;
}

function actionable(rows) {
  return rows.filter((row) => row.fix);
}

module.exports = {
  PLUGIN_NAME,
  PLUGIN_ROOT,
  GRAPHIFY_PACKAGE,
  GRAPHIFY_SKILL,
  COMPANION_PLUGINS,
  kit,
  kitRows,
  behindOrigin,
  graphify,
  isOutdated,
  companions,
  diagnose,
  actionable,
  has,
};
