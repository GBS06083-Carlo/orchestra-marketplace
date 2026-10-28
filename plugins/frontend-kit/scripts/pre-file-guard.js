const { config, readInput, block, escapeRegExp } = require('./lib');

const input = readInput();
const filePath = (input.tool_input && (input.tool_input.file_path || input.tool_input.notebook_path)) || '';
if (!filePath) {
  process.exit(0);
}
const cfg = config();
const isRead = input.tool_name === 'Read';

// Il confronto è sul nome del file, non sulla sottostringa del percorso: una
// voce come `.npmrc` deve bloccare il file, non ogni documento che lo nomini
// (`translate-api.key-rotazione.md` è la procedura di rotazione, non la chiave).
// Una voce che contiene `/` è un percorso e va confrontata come tale.
if (cfg.credentials.length > 0) {
  const names = cfg.credentials.map(escapeRegExp).join('|');
  if (new RegExp(`(?:^|/)(?:${names})$`).test(filePath)) {
    block(`Blocco: ${filePath} è materiale di credenziali e non va letto né modificato.`);
  }
}

if (isRead) {
  process.exit(0);
}

const dirs = cfg.generated.map(escapeRegExp).join('|');
const generated = new RegExp(`(?:^|/)(?:${dirs})/`).test(filePath) || /\.generated\.[jt]s$/.test(filePath) || /(?:^|\/)(?:CHANGELOG\.md|pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/.test(filePath);
if (generated) {
  block(`Blocco: ${filePath} è un file generato. Rigeneralo con lo script del progetto invece di modificarlo a mano.`);
}
