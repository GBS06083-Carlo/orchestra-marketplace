// Stato degli strumenti esterni su cui il kit si appoggia: graphify (CLI pipx
// più la skill) e i plugin compagni del marketplace ufficiale.
//
// Rileva soltanto. Nessuna funzione qui installa o aggiorna nulla: i comandi
// vengono proposti a chi legge, che decide se eseguirli. L'hook SessionStart
// stampa il riepilogo, la skill `fe-kit-doctor` lo esegue su richiesta.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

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

// Righe di diagnosi: ognuna dice cosa manca e con quale comando si risolve.
// `remote` abilita il controllo degli aggiornamenti, che richiede rete.
function diagnose(remote) {
  const g = graphify(remote);
  const rows = [];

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
  GRAPHIFY_PACKAGE,
  GRAPHIFY_SKILL,
  COMPANION_PLUGINS,
  graphify,
  isOutdated,
  companions,
  diagnose,
  actionable,
  has,
};
