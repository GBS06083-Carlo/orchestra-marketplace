#!/usr/bin/env node
// Regole `permissions.allow` per i comandi che la skill doctor lancia.
//
// In modalità automatica il classificatore blocca le scritture di configurazione
// di agenti e di tool di terze parti dentro un repository, anche quando l'utente
// le ha chieste: il testo della skill non basta, il classificatore non lo legge
// come autorizzazione. Queste regole, aggiunte nel settings.json del progetto
// dopo la conferma dell'utente, lasciano passare solo i comandi del kit.
//
// Uso:
//   node allow-rules.js status                 stato dei gruppi, in JSON
//   node allow-rules.js apply <gruppo> [...]   aggiunge le regole dei gruppi indicati
const fs = require('fs');
const path = require('path');
const toolchain = require('./toolchain');
const { projectDir } = require('./lib');

const SETTINGS_FILE = path.join('.claude', 'settings.json');

// Un gruppo corrisponde a una voce della domanda di doctor: chi sceglie un gruppo
// accetta tutte le sue regole, e nient'altro.
function groups() {
  const marketplace = toolchain.kit().marketplace;
  return {
    tools: {
      label: 'Aggiornamento dei tool (graphify via pipx, rtk via brew)',
      rules: ['Bash(pipx upgrade graphifyy)', 'Bash(brew upgrade rtk)'],
    },
    graphify: {
      label: 'Riallineamento di graphify nei repository (skill e hook)',
      rules: ['Bash(graphify install --project --platform claude)', 'Bash(graphify hook install)'],
    },
    plugin: {
      label: 'Aggiornamento del plugin frontend-kit',
      rules: marketplace
        ? [`Bash(claude plugin marketplace update ${marketplace})`, `Bash(claude plugin update frontend-kit@${marketplace})`]
        : [],
    },
  };
}

function settingsPath(dir = projectDir()) {
  return path.join(dir, SETTINGS_FILE);
}

// Un JSON non leggibile o non oggetto lancia l'errore: il file non viene mai
// riscritto da zero, altrimenti si perderebbero gli hook del progetto.
function readSettings(file) {
  if (!fs.existsSync(file)) {
    return {};
  }
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${file} non è un oggetto JSON`);
  }
  if (parsed.permissions !== undefined && (parsed.permissions === null || typeof parsed.permissions !== 'object' || Array.isArray(parsed.permissions))) {
    throw new Error(`${file}: "permissions" non è un oggetto`);
  }
  return parsed;
}

function allowList(settings) {
  const list = settings.permissions?.allow;
  return Array.isArray(list) ? list : [];
}

// Per ogni gruppo: le regole che mancano nel file. Un gruppo senza regole
// (plugin non installato, marketplace sconosciuto) non viene proposto.
function status(dir = projectDir()) {
  const current = allowList(readSettings(settingsPath(dir)));
  return Object.entries(groups())
    .filter(([, group]) => group.rules.length > 0)
    .map(([id, group]) => ({
      id,
      label: group.label,
      missing: group.rules.filter((rule) => !current.includes(rule)),
    }));
}

// Aggiunge le regole dei gruppi indicati, senza duplicati e senza toccare il resto
// del file. Non scrive nulla se non c'è niente da aggiungere.
function apply(dir, groupIds) {
  const all = groups();
  const unknown = groupIds.filter((id) => !all[id]);
  if (unknown.length > 0) {
    throw new Error(`gruppi sconosciuti: ${unknown.join(', ')}`);
  }
  const file = settingsPath(dir);
  const settings = readSettings(file);
  const current = allowList(settings);
  const added = [];
  groupIds.forEach((id) => {
    all[id].rules.forEach((rule) => {
      if (!current.includes(rule) && !added.includes(rule)) {
        added.push(rule);
      }
    });
  });
  if (added.length === 0) {
    return { file, added };
  }
  settings.permissions = { ...(settings.permissions ?? {}), allow: [...current, ...added] };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  return { file, added };
}

module.exports = { groups, settingsPath, readSettings, status, apply };

if (require.main === module) {
  const [command, ...ids] = process.argv.slice(2);
  try {
    if (command === 'status') {
      process.stdout.write(`${JSON.stringify(status(), null, 2)}\n`);
    } else if (command === 'apply' && ids.length > 0) {
      process.stdout.write(`${JSON.stringify(apply(projectDir(), ids), null, 2)}\n`);
    } else {
      process.stderr.write('Uso: allow-rules.js status | allow-rules.js apply <gruppo> [...]\n');
      process.exit(1);
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}
