// Verifica i preset contro progetti reali, senza scrivere nulla nei progetti:
// la config del preset viene copiata in una cartella temporanea insieme a file
// reali del progetto, e gli hook vengono eseguiti su quella.
//
// Uso: node scripts/__tests__/against-real-project.js <preset>[:runner] <percorso-progetto>
// Esempio: node ... angular:vitest ~/progetti/la-mia-webapp
//
// Accetta anche i vecchi nomi composti (`angular-jest`), che il kit traduce:
// è il modo più diretto per verificare che la compatibilità regga.
const fs = require('fs');
const os = require('os');
const path = require('path');
if (process.platform === 'win32') {
  console.error('against-real-project usa zsh, grep e find: eseguilo su macOS o Linux.');
  process.exit(2);
}
const { execFileSync } = require('child_process');

const SCRIPTS = path.resolve(__dirname, '..');
const PRESETS = path.resolve(__dirname, '..', '..', 'presets');

const [target, projectArg] = process.argv.slice(2);
if (!target || !projectArg) {
  process.stdout.write('Uso: node against-real-project.js <preset>[:runner] <percorso-progetto>\n');
  process.exit(1);
}

const legacy = /^([a-z]+)-(jest|vitest|karma)$/.exec(target);
const [preset, runner] = legacy ? [legacy[1], legacy[2]] : target.split(':');

const project = path.resolve(projectArg.replace(/^~/, os.homedir()));
const presetConfig = path.join(PRESETS, preset, 'frontend-kit.json');
if (!fs.existsSync(presetConfig) || !fs.existsSync(project)) {
  process.stdout.write(`Preset o progetto inesistente: ${presetConfig} / ${project}\n`);
  process.exit(1);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-kit-real-'));
fs.mkdirSync(path.join(root, '.claude'), { recursive: true });
const config = JSON.parse(fs.readFileSync(presetConfig, 'utf8'));
if (runner) {
  config.test.runner = runner;
}

// Il preset non conosce il design system del progetto: lo deduco dai sorgenti,
// come farebbe frontend-kit:init.
const prefix = detectVarPrefix(project);
if (prefix) {
  config.styles.varPrefix = prefix;
}
fs.writeFileSync(path.join(root, '.claude', 'frontend-kit.json'), JSON.stringify(config, null, 2));

function detectVarPrefix(dir) {
  try {
    const out = execFileSync('zsh', ['-c', `grep -rhoE 'var\\(--[a-z0-9-]+' ${JSON.stringify(path.join(dir, 'src'))} --include='*.scss' 2>/dev/null | sed -E 's/var\\(//' | sed -E 's/(--[a-z]+-[a-z]+-[a-z]+-).*/\\1/' | sort | uniq -c | sort -rn | head -1`], { encoding: 'utf8' });
    const match = out.trim().match(/(--[a-z0-9-]+-)$/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function run(hook, input) {
  try {
    const stdout = execFileSync('node', [path.join(SCRIPTS, hook)], {
      input: JSON.stringify({ cwd: root, ...input }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
    return { code: 0, stdout, stderr: '' };
  } catch (error) {
    return { code: error.status, stdout: String(error.stdout || ''), stderr: String(error.stderr || '') };
  }
}

// Copia nel progetto temporaneo un file reale, così gli hook leggono contenuto vero.
function copyReal(relative) {
  const source = path.join(project, relative);
  if (!fs.existsSync(source)) {
    return null;
  }
  const target = path.join(root, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
  return target;
}

function findFirst(relativeDir, pattern, limit) {
  const dir = path.join(project, relativeDir);
  if (!fs.existsSync(dir)) {
    return [];
  }
  const out = execFileSync('zsh', ['-c', `find ${JSON.stringify(dir)} -name ${JSON.stringify(pattern)} -not -path '*/node_modules/*' | head -${limit}`], { encoding: 'utf8' });
  return out.split('\n').filter(Boolean).map((file) => path.relative(project, file));
}

process.stdout.write(`\nProgetto: ${project}\nFramework: ${config.framework.name}${config.framework.version ? ` ${config.framework.version}` : ''}  runner: ${config.test.runner}  varPrefix: ${config.styles.varPrefix || '(nessuno)'}\n\n`);

let flagged = 0;
let clean = 0;

// Esegue gli hook su un campione di file reali e riporta cosa segnalano.
const samples = [
  ...findFirst('src', '*.ts', 40),
  ...findFirst('src', '*.scss', 20),
];

samples.forEach((relative) => {
  const target = copyReal(relative);
  if (!target) {
    return;
  }
  const hook = /\.scss$/.test(relative) ? 'post-scss-lint.js' : 'post-edit-lint.js';
  const result = run(hook, { tool_name: 'Write', tool_input: { file_path: target } });
  if (result.stdout.includes('additionalContext')) {
    flagged += 1;
    const payload = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
    const lines = payload.split('\n').filter((line) => /^riga /.test(line));
    process.stdout.write(`▲ ${relative}\n${lines.map((l) => `    ${l}`).join('\n')}\n`);
  } else if (result.code === 0) {
    clean += 1;
  } else {
    process.stdout.write(`✖ ${relative}: hook uscito con code=${result.code} ${result.stderr.trim()}\n`);
  }
});

// Parità i18n sui locale reali.
const localeDir = config.i18n.dir;
const locales = findFirst(localeDir, '*.json', 50);
if (locales.length > 0) {
  locales.forEach(copyReal);
  const some = locales.find((l) => !l.endsWith(config.i18n.reference));
  if (some) {
    const result = run('post-i18n-parity.js', { tool_name: 'Write', tool_input: { file_path: path.join(root, some) } });
    const payload = result.stdout.includes('additionalContext') ? JSON.parse(result.stdout).hookSpecificOutput.additionalContext : null;
    process.stdout.write(`\ni18n (${locales.length} locale): ${payload ? payload.split('\n').slice(1, 6).join('\n  ') : 'parità rispettata'}\n`);
  }
}

fs.rmSync(root, { recursive: true, force: true });
process.stdout.write(`\n${samples.length} file analizzati: ${flagged} con segnalazioni, ${clean} puliti\n`);
