const fs = require('fs');
const path = require('path');
const platform = require('./platform');

const CONFIG_FILE = path.join('.claude', 'frontend-kit.json');

// Soglie di versione delle API del framework. Sono conoscenza esterna — non
// deducibili dal registry come le peerDependencies — quindi stanno qui, in un
// punto solo, invece che sparse fra hook, skill e template.
const FRAMEWORK_SINCE = {
  angular: {
    controlFlow: 17,      // @if / @for / @switch
    resource: 19,         // resource(), linkedSignal()
    noAllowSignalWrites: 19, // allowSignalWrites rimosso: sotto la 19 è legittimo
  },
  react: {
    removedApis: 19,      // propTypes, ReactDOM.render, ref stringa, Legacy Context, react-dom/test-utils
  },
};

// Valori che il kit fissa e non chiede all'utente: la soglia di coverage e il
// divieto di attribuzione AI. Non sono default: sovrascrivono la config.
const KIT_FIXED = {
  test: { threshold: 95 },
  git: { noAiAttribution: true },
};

// Chiavi che la config deve dichiarare. Una chiave assente non prende un
// valore dal kit: significa "non ancora risposto" e il kit la tratta come
// spenta, segnalandolo a inizio sessione. `null` è una risposta esplicita.
const REQUIRED_KEYS = [
  'framework.name',
  'framework.version',
  'packageManager',
  'subprojects',
  'test.runner',
  'test.command',
  'lint',
  'build',
  'i18n.dir',
  'i18n.reference',
  'styles.varPrefix',
  'styles.requireFallback',
  'styles.designSystem',
  'docs.jsdoc',
  'docs.generate',
  'docs.dir',
  'graphify.keepVersions',
  'graphify.logLines',
  'git.forge',
  'git.protectedBranches',
  'generated',
  'credentials',
];

function projectDir() {
  return process.env.CLAUDE_PROJECT_DIR || process.cwd();
}

// Porta al nuovo schema una config scritta in qualunque versione del formato,
// così il resto del kit legge solo `framework` e ignora che `preset` sia
// esistito. Il vecchio `preset: "angular-jest"` univa due scelte indipendenti:
// quale framework e quale runner.
function normalize(user) {
  const out = { ...user };
  const legacy = /^([a-z]+)-(jest|vitest|karma)$/.exec(out.preset || '');

  if (!out.framework && legacy) {
    out.framework = { name: legacy[1], version: null };
  }
  if (legacy && (!out.test || !out.test.runner)) {
    out.test = { ...out.test, runner: legacy[2] };
  }
  delete out.preset;

  // `framework` è un oggetto unico: lo si normalizza intero, senza fondere campi.
  if (out.framework) {
    const { name, version } = out.framework;
    const major = parseInt(version, 10);
    out.framework = {
      name: name || null,
      version: Number.isFinite(major) ? major : null,
    };
  }

  // I sottoprogetti sono percorsi: una voce che non è una stringa non può essere risolta
  // e farebbe fallire gli hook. Un valore che non è un elenco non dichiara nulla.
  if (out.subprojects !== undefined) {
    out.subprojects = Array.isArray(out.subprojects) ? out.subprojects.filter((p) => typeof p === 'string') : [];
  }

  if (out.git && out.git.protectedBranches) {
    out.git = { ...out.git, protectedBranches: branchPolicy(out.git.protectedBranches) };
  }
  return out;
}

// `protectedBranches` governa due politiche distinte: su quali branch non si
// committa, e verso quali non si pusha. Un elenco solo le fonde, e certe
// combinazioni legittime diventano inesprimibili — proteggere `develop` dai
// commit diretti lasciando passare il push di un merge, per esempio: togliere
// `develop` dall'elenco spegnerebbe anche la guardia che si vuole tenere.
//
// L'array resta valido e vale per entrambe le azioni. La forma oggetto è
// invece una dichiarazione completa: una chiave omessa significa "nessun
// branch protetto per quell'azione", non "eredita i default", perché chi
// scrive `{ "commit": [...] }` sta dicendo cosa vuole, non cosa gli manca.
function branchPolicy(value) {
  if (Array.isArray(value)) {
    return { commit: value, push: value };
  }
  if (!value || typeof value !== 'object') {
    return { commit: [], push: [] };
  }
  return {
    commit: Array.isArray(value.commit) ? value.commit : [],
    push: Array.isArray(value.push) ? value.push : [],
  };
}

const configs = new Map();

function readUserConfig(dir) {
  const file = path.join(dir, CONFIG_FILE);
  if (!fs.existsSync(file)) {
    return { present: false, error: null, user: {} };
  }
  try {
    return { present: true, error: null, user: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (err) {
    return { present: true, error: err.message, user: {} };
  }
}

function valueAt(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
}

// Chiavi a insieme chiuso: un valore fuori dall'insieme vale come non dichiarato.
// `null` è una risposta valida dove significa qualcosa di preciso (per
// `git.forge`: il remoto non è un forge).
const ALLOWED_VALUES = {
  'git.forge': [null, 'github', 'gitlab'],
};

function isDeclared(user, key) {
  const value = valueAt(user, key);
  if (value === undefined) {
    return false;
  }
  return ALLOWED_VALUES[key] ? ALLOWED_VALUES[key].includes(value) : true;
}

/**
 * Stato della config in `dir`: se esiste, se si legge, e quali chiavi richieste
 * mancano o hanno un valore non ammesso. Nel workspace multi-repo la radice
 * elenca i `subprojects` e le chiavi per progetto (`styles.designSystem`,
 * `git.forge`, ...) stanno nel file di ciascun sottoprogetto: una chiave vale
 * se la radice la dichiara, oppure se ogni sottoprogetto la dichiara.
 * @param {string} [dir] cartella del progetto o del workspace
 * @returns {{present: boolean, error: string|null, missing: string[]}}
 */
function configStatus(dir = projectDir()) {
  const { present, error, user } = readUserConfig(dir);
  if (!present || error) {
    return { present, error, missing: [] };
  }
  const subprojects = Array.isArray(user?.subprojects) ? user.subprojects : [];
  const projectUsers = subprojects
    .filter(p => typeof p === 'string' && p !== '.')
    .map(p => readUserConfig(path.join(dir, p)).user);
  const declaredInEveryProject = key => projectUsers.length > 0 && projectUsers.every(u => isDeclared(u, key));
  return {
    present,
    error,
    missing: REQUIRED_KEYS.filter(key => !isDeclared(user, key) && !declaredInEveryProject(key)),
  };
}

// Config del progetto in `dir` (quello della sessione, di default). Non
// aggiunge valori: le chiavi non dichiarate restano undefined e ogni consumer
// le tratta come spente. Fanno eccezione solo i valori fissati da KIT_FIXED.
function config(dir = projectDir()) {
  if (configs.has(dir)) {
    return configs.get(dir);
  }
  const normalized = normalize(readUserConfig(dir).user);
  // I valori fissati dal kit sovrascrivono solo le proprie chiavi: nessuna fusione generica.
  const cfg = { ...normalized, test: { ...normalized.test, ...KIT_FIXED.test }, git: { ...normalized.git, ...KIT_FIXED.git } };
  configs.set(dir, cfg);
  return cfg;
}

function hasConfig(dir) {
  return fs.existsSync(path.join(dir, CONFIG_FILE));
}

// Gli hook del kit restano fermi in un progetto senza config: la config la
// scrive frontend-kit:init solo dopo la conferma dell'utente, quindi è lì che il kit
// si attiva.
function exitUnlessConfigured() {
  if (!hasConfig(projectDir())) {
    process.exit(0);
  }
}

// `dir` è `root` o una sua sottocartella.
function isWithin(dir, root) {
  const rel = path.relative(root, dir);
  return rel === '' || !platform.escapes(rel);
}

function isAngular(cfg) {
  return (cfg || config()).framework?.name === 'angular';
}

// Vero quando la versione dichiarata raggiunge la soglia. Una versione non
// dichiarata risponde vero: il kit resta com'era prima che il campo esistesse,
// invece di spegnere regole in silenzio.
function atLeast(major, cfg) {
  const version = (cfg || config()).framework?.version;
  return version == null || version >= major;
}

function isConfigured() {
  return fs.existsSync(path.join(projectDir(), CONFIG_FILE));
}

function readInput() {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    return {};
  }
}

function block(message) {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

function context(eventName, text) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: eventName, additionalContext: text } }));
  process.exit(0);
}

// Sottoprogetto che contiene il file, o '.' in un progetto a repo singolo.
// null quando il file è fuori da ogni sottoprogetto dichiarato.
function projectOf(filePath, cfg) {
  if (!filePath) {
    return null;
  }
  // La config usa sempre '/': il percorso relativo va normalizzato, altrimenti su
  // Windows un sottoprogetto annidato (apps/web) non verrebbe mai riconosciuto.
  const rel = path.relative(projectDir(), path.resolve(filePath)).split(path.sep).join('/');
  if (rel.startsWith('..')) {
    return null;
  }
  const subprojects = (cfg || config()).subprojects ?? [];
  if (subprojects.length === 1 && subprojects[0] === '.') {
    return '.';
  }
  return subprojects.find((p) => rel === p || rel.startsWith(`${p}/`)) || null;
}

function resolveProject(project) {
  if (!project || project === '.') {
    return projectDir();
  }
  return path.join(projectDir(), project);
}

/**
 * Avviso per un package.json che aggancia ancora `sync-npm-lock` a `postinstall`:
 * lo script va nello script `version`, al rilascio, perché a ogni install
 * rigenererebbe il lockfile con una risoluzione npm completa. Il messaggio
 * propone la catena da scrivere in `version`, partendo da quella già presente.
 *
 * @param {string} dir cartella del package.json da controllare
 * @param {string} label nome con cui il progetto compare nei messaggi
 * @returns {string|null} l'avviso, o null se il package.json non c'è, non si legge o è già a posto
 */
function npmLockWiringNotice(dir, label) {
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
  const scripts = pkg?.scripts ?? {};
  if (typeof scripts.postinstall !== 'string' || !scripts.postinstall.includes('sync-npm-lock')) {
    return null;
  }
  const chain = typeof scripts.version === 'string' && scripts.version ? `${scripts.version} && ` : '';
  return `${label}/package.json: sync-npm-lock è in "postinstall" e rigenera package-lock.json a ogni install. Spostalo nello script "version", dopo il bump: "version": "${chain}node ./scripts/sync-npm-lock.js && git add package-lock.json", e rimuovi la chiamata da "postinstall".`;
}

const SYNC_STEPS = [/^node\s+(?:\.\/)?scripts\/sync-npm-lock\.js$/, /^git add package-lock\.json$/];

/**
 * Toglie da uno script la catena di sync-npm-lock (`node ./scripts/sync-npm-lock.js`
 * e il `git add package-lock.json` che la segue). I passi sono separati da `&&`.
 *
 * @param {string} value comando dello script
 * @returns {string} il comando senza i passi del sync, vuoto se non resta nulla
 */
function withoutNpmLockSync(value) {
  const steps = value.split('&&').map(step => step.trim());
  if (!steps.some(step => SYNC_STEPS[0].test(step))) {
    return value;
  }
  return steps.filter(step => !SYNC_STEPS.some(re => re.test(step))).join(' && ');
}

/**
 * Riscrive uno script per il package manager del progetto: con npm toglie il
 * sync di package-lock.json, con un altro gestore sostituisce `npm run changelog`.
 *
 * @param {string} value comando dello script
 * @param {string} packageManager gestore dichiarato nella config
 * @returns {string} lo script riscritto, uguale a `value` se non c'è nulla da correggere
 */
function rewrittenScript(value, packageManager) {
  if (packageManager === 'npm') {
    return withoutNpmLockSync(value);
  }
  return value.replace(/\bnpm run changelog\b/g, `${packageManager} run changelog`);
}

/**
 * Calcola come allineare gli script del package.json al package manager del
 * progetto, per i progetti nati con una versione precedente del kit: con npm
 * togliere sync-npm-lock (`npm install` aggiorna già il lockfile) e cancellarne
 * il file; con un altro gestore sostituire `npm run changelog` con quello del
 * progetto. Non scrive nulla.
 *
 * @param {string} dir cartella del package.json
 * @param {string|undefined} packageManager gestore dichiarato nella config
 * @param {string} label nome con cui il progetto compare nei messaggi
 * @returns {{file: string, raw: string, pkg: object, edits: Object<string, string>, syncFile: string|null, changes: string[]}|null} il piano, o null se non c'è nulla da correggere
 */
function planPackageScripts(dir, packageManager, label) {
  const file = path.join(dir, 'package.json');
  let raw;
  let pkg;
  try {
    raw = fs.readFileSync(file, 'utf8');
    pkg = JSON.parse(raw);
  } catch {
    return null;
  }
  const scripts = pkg?.scripts;
  if (!packageManager || !scripts || typeof scripts !== 'object') {
    return null;
  }
  const changes = [];
  const edits = {};
  for (const [name, value] of Object.entries(scripts)) {
    if (typeof value !== 'string') {
      continue;
    }
    const next = rewrittenScript(value, packageManager);
    if (next === value) {
      continue;
    }
    edits[name] = next;
    changes.push(`${label}/package.json: script "${name}" allineato a ${packageManager}`);
  }
  let syncFile = path.join(dir, 'scripts', 'sync-npm-lock.js');
  if (packageManager !== 'npm' || !fs.existsSync(syncFile)) {
    syncFile = null;
  } else {
    changes.push(`${label}/scripts/sync-npm-lock.js da rimuovere: con npm package-lock.json si aggiorna da solo`);
  }
  if (changes.length === 0) {
    return null;
  }
  return { file, raw, pkg, edits, syncFile, changes };
}

/**
 * Applica il piano di `planPackageScripts`: riscrive il package.json mantenendo
 * indentazione e newline finale, e cancella `scripts/sync-npm-lock.js` se il
 * piano lo prevede. Idempotente: un progetto già a posto non ha piano.
 *
 * @param {string} dir cartella del package.json
 * @param {string|undefined} packageManager gestore dichiarato nella config
 * @param {string} label nome con cui il progetto compare nei messaggi
 * @returns {string[]} le correzioni applicate, vuoto se non è cambiato nulla
 */
function migratePackageScripts(dir, packageManager, label) {
  const plan = planPackageScripts(dir, packageManager, label);
  if (!plan) {
    return [];
  }
  const { file, raw, pkg, edits, syncFile } = plan;
  const names = Object.keys(edits);
  for (const name of names) {
    if (edits[name] === '') {
      delete pkg.scripts[name];
    } else {
      pkg.scripts[name] = edits[name];
    }
  }
  if (names.length > 0) {
    const indent = /^[ \t]+(?=")/m.exec(raw)?.[0] ?? 2;
    fs.writeFileSync(file, `${JSON.stringify(pkg, null, indent)}${raw.endsWith('\n') ? '\n' : ''}`);
  }
  if (syncFile) {
    fs.rmSync(syncFile, { force: true });
  }
  return plan.changes;
}

// Riconosce un comando di test lanciato da Bash. Il runner può essere invocato
// dallo script del package manager, dal suo binario diretto, o dalla CLI del
// framework quando ne ha una. Senza nessuno dei tre il kit non sa riconoscere
// un test lanciato.
/**
 * Costruisce la regex che riconosce un comando di test della configurazione.
 * @param {object} cfg Configurazione del kit.
 * @returns {RegExp|null} La regex, o `null` se il kit non sa riconoscere un test.
 */
function testCommandPattern(cfg) {
  const testCommand = cfg.test?.command;
  const alternatives = [];
  if (cfg.packageManager && testCommand) {
    const testWord = String(testCommand).trim().split(/\s+/).pop();
    alternatives.push(`\\b${escapeRegExp(cfg.packageManager)}\\s+(?:run\\s+)?${escapeRegExp(testWord)}\\b`);
  }
  if (cfg.test?.runner) {
    alternatives.push(`\\b${escapeRegExp(cfg.test.runner)}\\b`);
  }
  if (alternatives.length === 0) {
    return null;
  }
  if (isAngular(cfg)) {
    alternatives.push(String.raw`\bng\s+test\b`);
  }
  return new RegExp(alternatives.join('|'));
}

// Wrapper che rtk e caveman antepongono al comando prima che parta: il percorso
// del binario di caveman può essere quotato (e contenere spazi) o assente.
const COMMAND_WRAPPERS = /^(?:rtk\s+|(?:'[^']*caveman'|"[^"]*caveman"|(?:\S*\/)?caveman)\s+shrink\s+--\s+)+/;

/**
 * Riduce un comando di test alla forma della configurazione: toglie spazi ai
 * bordi, un `cd <percorso> &&` iniziale e i wrapper `rtk` e `caveman shrink --`,
 * che gli hook PreToolUse riscrivono prima che l'hook di registrazione lo veda.
 * @param {string} command Comando Bash così come è stato lanciato.
 * @returns {string} Il comando normalizzato.
 */
function normalizeTestCommand(command) {
  return String(command)
    .trim()
    .replace(LEADING_CD, '')
    .replace(COMMAND_WRAPPERS, '');
}

// `cd <percorso> &&` iniziale, con il percorso nudo o tra apici.
const LEADING_CD = /^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*/;

/**
 * Cartella a cui appartiene l'esito di un comando di test: la radice del
 * progetto, o il sottoprogetto in cui il comando gira. Il sottoprogetto si
 * ricava dal `cd <percorso> &&` iniziale e, senza `cd`, dalla cartella di
 * lavoro della sessione. Conta solo se è dichiarato in `subprojects`: un
 * percorso qualunque non sposta la destinazione dello stato.
 * @param {string} command Comando Bash così come è stato lanciato.
 * @param {string|undefined} cwd Cartella di lavoro della sessione al momento del comando.
 * @param {object} [cfg] Configurazione della radice.
 * @returns {string} Percorso assoluto della cartella che riceve lo stato.
 */
function testTargetDir(command, cwd, cfg = config()) {
  const root = projectDir();
  let target = root;
  if (typeof cwd === 'string' && path.isAbsolute(cwd)) {
    target = cwd;
  }
  const cd = String(command).trim().match(/^cd\s+("[^"]*"|'[^']*'|\S+)\s*&&/);
  if (cd) {
    target = path.resolve(target, cd[1].replace(/^["']|["']$/g, ''));
  }
  const project = projectOf(target, cfg);
  if (project === null || project === '.') {
    return root;
  }
  return path.join(root, project);
}

/**
 * Somma i record di un file lcov e li riduce a tre percentuali.
 * Una metrica senza elementi (per esempio nessun ramo) vale 100.
 * @param {string} text Contenuto del file lcov.
 * @returns {{lines: number, branches: number, functions: number}|null} Percentuali con una cifra decimale, o `null` se il testo non ha elementi da contare.
 */
function parseLcov(text) {
  const totals = { LF: 0, LH: 0, BRF: 0, BRH: 0, FNF: 0, FNH: 0 };
  String(text).split('\n').forEach(line => {
    const [key, value] = line.split(':');
    if (Object.hasOwn(totals, key)) {
      totals[key] += Number(value) || 0;
    }
  });
  if (totals.LF + totals.BRF + totals.FNF === 0) {
    return null;
  }
  const percent = (hit, found) => {
    if (found === 0) {
      return 100;
    }
    return Math.round((hit / found) * 1000) / 10;
  };
  return {
    lines: percent(totals.LH, totals.LF),
    branches: percent(totals.BRH, totals.BRF),
    functions: percent(totals.FNH, totals.FNF),
  };
}

// Sottoprogetti con file sorgente modificati (Edit/Write) e senza test
// rilanciati dopo l'ultima modifica, ricostruiti dal transcript della sessione.
function pendingTests(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) {
    return [];
  }

  const cfg = config();
  const subprojects = cfg.subprojects ?? [];
  const testPattern = testCommandPattern(cfg);
  if (testPattern === null) {
    return [];
  }
  const edited = new Set();
  const tested = new Set();

  fs.readFileSync(transcriptPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .forEach((line) => {
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        return;
      }
      const content = entry.message && entry.message.content;
      if (entry.type !== 'assistant' || !Array.isArray(content)) {
        return;
      }
      content.filter((item) => item.type === 'tool_use').forEach((item) => {
        const toolInput = item.input || {};
        if (/^(?:Edit|Write)$/.test(item.name) && isSource(toolInput.file_path || '')) {
          const project = projectOf(toolInput.file_path);
          if (project) {
            edited.add(project);
            tested.delete(project);
          }
        }
        if (item.name === 'Bash' && testPattern.test(toolInput.command || '')) {
          const named = subprojects.filter((p) => p !== '.' && String(toolInput.command).includes(p));
          if (named.length > 0) {
            named.forEach((p) => tested.add(p));
          } else {
            edited.forEach((project) => tested.add(project));
          }
        }
      });
    });

  return [...edited].filter((project) => !tested.has(project));
}

function isSource(filePath) {
  return /\.(?:ts|tsx|js|jsx|vue|svelte)$/.test(filePath) && !/\.d\.ts$/.test(filePath) && !isSpec(filePath);
}

function isSpec(filePath) {
  return /\.(?:spec|test)\.[jt]sx?$/.test(filePath);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// File con l'ultimo esito dei test, scritto da record-test-result.js e letto dal mod kit-status.
const TEST_STATE_FILE = path.join('.claude', 'frontend-kit-last-test.json');
// Copertura dell'ultima corsa in formato lcov, scritta dal runner e letta da record-test-result.js.
const TEST_LCOV_FILE = path.join('.claude', 'frontend-kit-last-test.lcov');
// Percorso standard dei reporter lcov di Vitest e Jest, usato quando il runner non scrive il file del kit.
const TEST_LCOV_FALLBACK_FILE = path.join('coverage', 'lcov.info');

module.exports = {
  TEST_STATE_FILE,
  TEST_LCOV_FILE,
  TEST_LCOV_FALLBACK_FILE,
  parseLcov,
  CONFIG_FILE,
  KIT_FIXED,
  REQUIRED_KEYS,
  FRAMEWORK_SINCE,
  config,
  configStatus,
  normalize,
  branchPolicy,
  isAngular,
  atLeast,
  isConfigured,
  hasConfig,
  exitUnlessConfigured,
  isWithin,
  projectDir,
  readInput,
  block,
  context,
  projectOf,
  resolveProject,
  npmLockWiringNotice,
  planPackageScripts,
  migratePackageScripts,
  pendingTests,
  testCommandPattern,
  normalizeTestCommand,
  testTargetDir,
  isSource,
  isSpec,
  escapeRegExp,
};
