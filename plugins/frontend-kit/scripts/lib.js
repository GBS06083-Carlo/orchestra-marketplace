const fs = require('fs');
const path = require('path');

const CONFIG_FILE = path.join('.claude', 'frontend-kit.json');

// Soglie di versione delle API del framework. Sono conoscenza esterna — non
// deducibili dal registry come le peerDependencies — quindi stanno qui, in un
// punto solo, invece che sparse fra hook, skill e template.
const ANGULAR_SINCE = {
  controlFlow: 17,      // @if / @for / @switch
  resource: 19,         // resource(), linkedSignal()
  noAllowSignalWrites: 19, // allowSignalWrites rimosso: sotto la 19 è legittimo
};

const DEFAULTS = {
  framework: { name: 'angular', version: null },
  packageManager: 'pnpm',
  subprojects: ['.'],
  test: { runner: 'jest', command: 'pnpm test', threshold: 95, clearCache: null },
  lint: 'pnpm lint',
  build: 'pnpm build',
  i18n: { dir: 'src/assets/i18n', reference: null },
  styles: { varPrefix: null, requireFallback: true, designSystem: null },
  docs: { jsdoc: true, generate: null, dir: null },
  git: { noAiAttribution: true, forge: null, protectedBranches: { commit: ['main', 'master'], push: ['main', 'master'] } },
  generated: ['dist', 'coverage', 'node_modules', '.angular', '.nx', 'build'],
  credentials: [],
};

function projectDir() {
  return process.env.CLAUDE_PROJECT_DIR || process.cwd();
}

function merge(base, override) {
  if (override === null || override === undefined) {
    return base;
  }
  if (Array.isArray(base) || typeof base !== 'object' || typeof override !== 'object' || Array.isArray(override)) {
    return override;
  }
  const out = { ...base };
  Object.keys(override).forEach((key) => {
    out[key] = merge(base[key], override[key]);
  });
  return out;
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

  // `framework` è atomico: merge() è ricorsivo, quindi senza questo un
  // `{ name: 'react' }` dell'utente erediterebbe in silenzio la versione
  // di default pensata per Angular.
  if (out.framework) {
    const { name, version } = out.framework;
    const major = parseInt(version, 10);
    out.framework = {
      name: name || DEFAULTS.framework.name,
      version: Number.isFinite(major) ? major : null,
    };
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

// Config del progetto in `dir` (quello della sessione, di default), con i
// default sopra per le chiavi omesse. Un progetto senza
// .claude/frontend-kit.json ricade interamente sui default.
function config(dir = projectDir()) {
  if (configs.has(dir)) {
    return configs.get(dir);
  }
  const file = path.join(dir, CONFIG_FILE);
  let user = {};
  if (fs.existsSync(file)) {
    try {
      user = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      user = {};
    }
  }
  const normalized = normalize(user);
  const cfg = merge(DEFAULTS, normalized);
  if (normalized.framework) {
    cfg.framework = normalized.framework;
  }
  configs.set(dir, cfg);
  return cfg;
}

function hasConfig(dir) {
  return fs.existsSync(path.join(dir, CONFIG_FILE));
}

// `dir` è `root` o una sua sottocartella.
function isWithin(dir, root) {
  const rel = path.relative(root, dir);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function isAngular(cfg) {
  return (cfg || config()).framework.name === 'angular';
}

// Vero quando la versione dichiarata raggiunge la soglia. Una versione non
// dichiarata risponde vero: il kit resta com'era prima che il campo esistesse,
// invece di spegnere regole in silenzio.
function atLeast(major, cfg) {
  const version = (cfg || config()).framework.version;
  return version === null || version >= major;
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
  const rel = path.relative(projectDir(), path.resolve(filePath));
  if (rel.startsWith('..')) {
    return null;
  }
  const subprojects = (cfg || config()).subprojects;
  if (subprojects.length === 1 && subprojects[0] === '.') {
    return '.';
  }
  return subprojects.find((p) => rel === p || rel.startsWith(`${p}${path.sep}`)) || null;
}

function resolveProject(project) {
  if (!project || project === '.') {
    return projectDir();
  }
  return path.join(projectDir(), project);
}

// Sottoprogetti con file sorgente modificati (Edit/Write) e senza test
// rilanciati dopo l'ultima modifica, ricostruiti dal transcript della sessione.
function pendingTests(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) {
    return [];
  }

  const subprojects = config().subprojects;
  const testCommand = config().test.command;
  const testWord = String(testCommand).trim().split(/\s+/).pop();
  // Il runner può essere invocato dallo script del package manager, dal suo
  // binario diretto, o dalla CLI del framework quando ne ha una.
  const alternatives = [
    `\\b${escapeRegExp(config().packageManager)}\\s+(?:run\\s+)?${escapeRegExp(testWord)}\\b`,
    `\\b${escapeRegExp(config().test.runner)}\\b`,
  ];
  if (isAngular()) {
    alternatives.push(String.raw`\bng\s+test\b`);
  }
  const testPattern = new RegExp(alternatives.join('|'));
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

module.exports = {
  CONFIG_FILE,
  DEFAULTS,
  ANGULAR_SINCE,
  config,
  normalize,
  branchPolicy,
  isAngular,
  atLeast,
  isConfigured,
  hasConfig,
  isWithin,
  projectDir,
  readInput,
  block,
  context,
  projectOf,
  resolveProject,
  pendingTests,
  isSource,
  isSpec,
  escapeRegExp,
};
