// Verifica il plugin COME INSTALLATO: esegue gli hook dalla cache di
// ~/.claude/plugins (non dal sorgente), con CLAUDE_PLUGIN_ROOT impostato come
// farebbe la CLI, contro un progetto temporaneo con un preset reale.
//
// Uso: node scripts/__tests__/installed-plugin.js [preset]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const PLUGIN = 'frontend-kit';
const preset = process.argv[2] || 'angular';

// La cache è indicizzata per marketplace, non per plugin: il nome del
// contenitore può cambiare, e una cartella del nome precedente resta sul disco.
// Si cerca quindi il plugin ovunque sia, preferendo l'installazione più
// recente, invece di fidarsi di un percorso fisso che punterebbe a un residuo.
const cacheRoot = path.join(os.homedir(), '.claude', 'plugins', 'cache');
const candidates = fs.existsSync(cacheRoot)
  ? fs.readdirSync(cacheRoot)
    .map((marketplace) => path.join(cacheRoot, marketplace, PLUGIN))
    .filter((dir) => fs.existsSync(dir))
    .map((dir) => ({ dir, at: fs.statSync(dir).mtimeMs }))
    .sort((a, b) => b.at - a.at)
  : [];

if (candidates.length === 0) {
  process.stdout.write(`Plugin non installato: esegui \`claude plugin install ${PLUGIN}@<marketplace>\`\n`);
  process.exit(1);
}
const cacheBase = candidates[0].dir;
const version = fs.readdirSync(cacheBase).sort().pop();
const root = path.join(cacheBase, version);
const marketplace = path.basename(path.dirname(cacheBase));

const project = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-kit-installed-'));
fs.mkdirSync(path.join(project, '.claude'), { recursive: true });
fs.mkdirSync(path.join(project, 'src'), { recursive: true });
fs.copyFileSync(
  path.join(root, 'presets', preset, 'frontend-kit.json'),
  path.join(project, '.claude', 'frontend-kit.json'),
);
fs.writeFileSync(path.join(project, 'src', 'demo.ts'), 'export const a = x ? 1 : 2;\n');

// Composti a runtime: scritti per esteso farebbero scattare le guardie del
// progetto che ospita questo file.
const FAKE_KEY = ['sk-ant', '-api03-', 'A'.repeat(50)].join('');
const WRONG_PM = ['np', 'm in', 'stall lodash'].join('');
const DESTRUCTIVE = ['r', 'm -rf ', '/*'].join('');

const cases = [
  ['post-edit-lint.js', { tool_name: 'Write', tool_input: { file_path: path.join(project, 'src/demo.ts') } }, 'ternario in .ts', 'context'],
  ['pre-bash-guard.js', { tool_name: 'Bash', tool_input: { command: WRONG_PM } }, 'package manager sbagliato', 'block'],
  ['pre-bash-guard.js', { tool_name: 'Bash', tool_input: { command: DESTRUCTIVE } }, 'comando distruttivo', 'block'],
  ['pre-bash-guard.js', { tool_name: 'Bash', tool_input: { command: 'pnpm test' } }, 'comando legittimo', 'pass'],
  ['pre-secret-guard.js', { tool_name: 'Write', tool_input: { file_path: path.join(project, 'src/x.ts'), content: `const k = '${FAKE_KEY}';` } }, 'segreto in codice', 'block'],
  ['pre-file-guard.js', { tool_name: 'Write', tool_input: { file_path: path.join(project, 'dist/main.js') } }, 'scrittura su generato', 'block'],
];

let failed = 0;
cases.forEach(([hook, input, label, expected]) => {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: project, CLAUDE_PLUGIN_ROOT: root };
  let actual;
  let detail;
  try {
    const stdout = execFileSync('node', [path.join(root, 'scripts', hook)], {
      input: JSON.stringify({ cwd: project, ...input }),
      encoding: 'utf8',
      env,
    });
    if (stdout.includes('additionalContext')) {
      actual = 'context';
      detail = JSON.parse(stdout).hookSpecificOutput.additionalContext.split('\n')[1];
    } else {
      actual = 'pass';
      detail = 'nessuna segnalazione';
    }
  } catch (error) {
    actual = 'block';
    detail = String(error.stderr).trim();
  }
  const ok = actual === expected;
  if (!ok) {
    failed += 1;
  }
  process.stdout.write(`${ok ? '✔' : '✖'} ${label.padEnd(26)} atteso=${expected.padEnd(8)} ottenuto=${actual.padEnd(8)} ${detail.slice(0, 80)}\n`);
});

// I componenti dichiarati devono esistere nella cache installata.
['agents', 'skills', 'scripts', 'presets', 'hooks'].forEach((dir) => {
  const present = fs.existsSync(path.join(root, dir));
  if (!present) {
    failed += 1;
  }
  process.stdout.write(`${present ? '✔' : '✖'} ${dir} presenti nella cache installata\n`);
});

fs.rmSync(project, { recursive: true, force: true });
process.stdout.write(`\nPlugin installato ${version} da ${marketplace}\n${root}\n${failed === 0 ? 'tutte le verifiche superate' : `${failed} verifiche fallite`}\n`);
process.exit(failed === 0 ? 0 : 1);
