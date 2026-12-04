const fs = require('fs');
const path = require('path');
const { config, readInput, context, escapeRegExp, CONFIG_FILE, exitUnlessConfigured } = require('./lib');

exitUnlessConfigured();

function flatten(value, prefix, out) {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    Object.keys(value).forEach((key) => flatten(value[key], prefix ? `${prefix}.${key}` : key, out));
  } else {
    out.add(prefix);
  }
  return out;
}

function keysOf(file) {
  return flatten(JSON.parse(fs.readFileSync(file, 'utf8')), '', new Set());
}

const input = readInput();
const filePath = (input.tool_input && input.tool_input.file_path) || '';
const cfg = config();
if (!cfg.i18n?.dir || !/\.json$/.test(filePath) || /\/(?:dist|node_modules|coverage)\//.test(filePath)) {
  process.exit(0);
}

const leaf = path.basename(cfg.i18n.dir);
if (!new RegExp(`(?:^|/)${escapeRegExp(leaf)}/(?:[^/]+/)?[^/]+\\.json$`).test(filePath)) {
  process.exit(0);
}

// Il locale di riferimento è la lingua in cui il team scrive le chiavi: non
// esiste un default sensato, e sceglierne uno a caso è peggio che non averlo.
// Confrontare contro il file sbagliato inverte "mancanti" e "in più" senza che
// nulla lo segnali, quindi quando manca si dice, invece di tacere.
const reference = cfg.i18n?.reference;
const dir = path.dirname(filePath);

if (!reference) {
  context('PostToolUse', `Parità i18n non verificata in ${dir}: \`i18n.reference\` non è dichiarato in ${CONFIG_FILE}. Indica il locale in cui vengono scritte le chiavi originali (la lingua sorgente del progetto, non una traduzione).`);
}

// `i18n.reference` è il nome del locale (es. `it-IT`), non del file: il file è `it-IT.json`.
const referenceName = reference.replace(/\.json$/, '');
const referenceFile = `${referenceName}.json`;

// Due layout: un file per lingua nella stessa cartella (`i18n/it-IT.json`), oppure
// una cartella per lingua con un file per namespace (`locales/it/common.json`,
// quello predefinito di i18next). Il secondo si riconosce dalla cartella di
// riferimento accanto a quella del file: senza quella prova resta il primo.
const localesRoot = path.dirname(dir);
const nested = path.basename(dir) !== leaf && fs.existsSync(path.join(localesRoot, referenceName)) && fs.statSync(path.join(localesRoot, referenceName)).isDirectory();
const namespace = path.basename(filePath);
const referencePath = nested ? path.join(localesRoot, referenceName, namespace) : path.join(dir, referenceFile);
const scope = nested ? localesRoot : dir;

if (!fs.existsSync(referencePath)) {
  context('PostToolUse', `Parità i18n non verificata in ${scope}: il riferimento \`${reference}\` dichiarato in ${CONFIG_FILE} non esiste${nested ? ` per il namespace ${namespace}` : ''}. Correggilo con il nome reale del locale sorgente.`);
}

let referenceKeys;
const problems = [];
try {
  referenceKeys = keysOf(referencePath);
} catch (error) {
  context('PostToolUse', `JSON non valido in ${referencePath}: ${error.message}`);
}

// Ogni altra lingua come `{ label, file }`: il nome del file nel layout piatto,
// quello della cartella nel layout annidato.
const others = nested
  ? fs.readdirSync(localesRoot, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name !== referenceName)
    .map(entry => ({ label: entry.name, file: path.join(localesRoot, entry.name, namespace) }))
  : fs.readdirSync(dir)
    .filter(name => name.endsWith('.json') && name !== referenceFile)
    .map(name => ({ label: name, file: path.join(dir, name) }));

others.forEach(({ label, file }) => {
  if (!fs.existsSync(file)) {
    problems.push(`${label}: file ${namespace} mancante`);
    return;
  }
  try {
    const keys = keysOf(file);
    const missing = [...referenceKeys].filter(key => !keys.has(key));
    const extra = [...keys].filter(key => !referenceKeys.has(key));
    if (missing.length > 0 || extra.length > 0) {
      problems.push(`${label}: ${missing.length} chiavi mancanti${missing.length > 0 ? ` (es. ${missing.slice(0, 3).join(', ')})` : ''}, ${extra.length} in più${extra.length > 0 ? ` (es. ${extra.slice(0, 3).join(', ')})` : ''}`);
    }
  } catch (error) {
    problems.push(`${label}: JSON non valido (${error.message})`);
  }
});

if (problems.length > 0) {
  context('PostToolUse', `Parità i18n rispetto a ${reference} non rispettata in ${scope}:\n${problems.slice(0, 15).join('\n')}\nUsa la skill i18n-sync per allineare i locale.`);
}
