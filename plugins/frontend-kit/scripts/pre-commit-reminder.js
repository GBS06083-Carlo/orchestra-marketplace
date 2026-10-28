const path = require('path');
const { execFileSync } = require('child_process');
const { config, projectDir, readInput, block, context, projectOf, resolveProject, pendingTests, isSpec } = require('./lib');

const input = readInput();
const command = (input.tool_input && input.tool_input.command) || '';
const match = command.match(/\bgit\s+(?:-C\s+(\S+)\s+)?(commit|push)\b/);
if (!match) {
  process.exit(0);
}

const cfg = config();
const base = match[1] ? path.resolve(input.cwd || projectDir(), match[1]) : input.cwd || projectDir();
const project = projectOf(base);
if (!project) {
  process.exit(0);
}
const dir = resolveProject(project);
const label = project === '.' ? 'il progetto' : project;

// Blocchi: commit/push su un branch protetto; commit con sorgenti modificati e test non rilanciati.
// Override per un singolo comando, solo dopo conferma dell'utente: prefisso FE_KIT_ALLOW_PROTECTED_BRANCH=1.
const action = match[2];
const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();

let branch = '';
try {
  branch = git('branch', '--show-current');
} catch {
  process.exit(0);
}
const protectedBranches = cfg.git.protectedBranches || [];
if (protectedBranches.includes(branch) && !/\bFE_KIT_ALLOW_PROTECTED_BRANCH=1\b/.test(command)) {
  block(`Blocco: git ${action} su ${label} mentre sei su "${branch}", che è un branch protetto. Lavora su un branch dedicato; se è voluto, chiedi conferma all'utente e ripeti il comando con il prefisso FE_KIT_ALLOW_PROTECTED_BRANCH=1.`);
}
if (action === 'push') {
  process.exit(0);
}
if (pendingTests(input.transcript_path).includes(project)) {
  block(`Blocco: in ${label} hai modificato file sorgente senza rilanciare i test dopo l'ultima modifica. Esegui la completion-gate (\`${cfg.test.command}\`, coverage ≥ ${cfg.test.threshold}%, \`${cfg.lint}\`) e ripeti il commit.`);
}

let files = [];
try {
  files = git('diff', '--cached', '--name-only').split('\n').filter(Boolean);
} catch {
  process.exit(0);
}

const reminders = [];
const touches = (pattern) => files.some((file) => pattern.test(file));

if (cfg.i18n.dir && touches(new RegExp(`${cfg.i18n.dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/[^/]*\\.json$`))) {
  reminders.push('File i18n nel commit: verifica la parità dei locale con la skill i18n-sync.');
}
if (touches(/\.(?:ts|tsx|js|jsx|vue|svelte)$/) && !files.some(isSpec)) {
  reminders.push(`Codice senza spec nel commit: conferma di aver lanciato \`${cfg.test.command}\` e che la coverage sia ≥ ${cfg.test.threshold}%.`);
}
if (touches(/\.(?:html|scss|css|vue|svelte)$/)) {
  reminders.push('UI toccata: esegui la skill accessibility-check (WCAG 2.2 AA e attributi di accessibilità tradotti).');
}
if (cfg.docs.jsdoc && touches(/\.(?:ts|tsx|js|jsx)$/)) {
  reminders.push('JSDoc sui metodi nuovi o modificati, con la skill docs-update.');
}

if (reminders.length > 0) {
  context('PreToolUse', `Promemoria pre-commit per ${label} (${files.length} file staged):\n- ${reminders.join('\n- ')}`);
}
