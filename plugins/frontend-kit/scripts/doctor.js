// Diagnosi leggibile della toolchain del kit, per la skill frontend-kit:doctor.
//
// Stampa e basta: nessun comando viene eseguito qui. I comandi proposti sono
// quelli che l'utente deciderà se lanciare, dopo averli visti.
const toolchain = require('./toolchain');
const allowRules = require('./allow-rules');

const MARK = { ok: '✔', outdated: '↑', missing: '✖', suggested: '○', unknown: '?' };
const rows = toolchain.diagnose(true);
const width = Math.max(...rows.map((row) => row.what.length));

process.stdout.write('\nToolchain del front-end kit\n\n');
rows.forEach((row) => {
  process.stdout.write(`${MARK[row.level] || '-'} ${row.what.padEnd(width)}  ${row.detail}\n`);
  if (row.fix) {
    process.stdout.write(`${' '.repeat(width + 3)}  → ${row.fix}\n`);
  }
});

// I due MCP arrivano dal plugin: non si installano, semmai si autenticano.
process.stdout.write(`\n${MARK.ok} MCP figma, atlassian  forniti dal plugin (.mcp.json); se un tool risponde "non autenticato", serve l'OAuth del rispettivo server\n`);

// Stato della config del progetto corrente: formato e versione dichiarata.
const fs = require('fs');
const path = require('path');
const { CONFIG_FILE, projectDir, config, configStatus, resolveProject, npmLockWiringNotice, planPackageScripts } = require('./lib');

const configFile = path.join(projectDir(), CONFIG_FILE);
if (fs.existsSync(configFile)) {
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  } catch {
    raw = {};
  }
  const cfg = config();
  const status = configStatus();
  if (raw.preset && !raw.framework) {
    process.stdout.write(`\n${MARK.outdated} ${CONFIG_FILE}  usa il vecchio campo "preset": "${raw.preset}" — funziona, il kit lo traduce\n     → sostituiscilo con "framework": { "name": "${cfg.framework?.name ?? '<framework>'}", "version": <major> } e "test.runner": "${cfg.test?.runner ?? '<runner>'}"\n`);
  } else if (status.missing.length > 0) {
    process.stdout.write(`\n${MARK.unknown} ${CONFIG_FILE}  chiavi non dichiarate: ${status.missing.join(', ')}\n     → dichiarale con la skill frontend-kit:init; finché mancano, le regole che ne dipendono restano spente\n`);
  } else if (!cfg.i18n?.reference && cfg.i18n?.dir && fs.existsSync(path.join(projectDir(), cfg.i18n.dir))) {
    process.stdout.write(`\n${MARK.unknown} ${CONFIG_FILE}  i18n.reference non dichiarato: la parità delle chiavi non viene verificata\n     → indica il locale in cui il team scrive le chiavi originali, non una traduzione\n`);
  } else if (cfg.framework?.name === 'none') {
    // Senza framework non esiste una major da dichiarare: chiederla sarebbe un
    // avviso senza risposta possibile (repo di tooling, librerie, il kit stesso).
    process.stdout.write(`\n${MARK.ok} ${CONFIG_FILE}  nessun framework, runner ${cfg.test?.runner}\n`);
  } else if (cfg.framework?.version == null) {
    process.stdout.write(`\n${MARK.unknown} ${CONFIG_FILE}  framework.version non dichiarata: le regole legate a una major restano tutte attive\n     → dichiarala per evitare avvisi che non valgono per la tua versione (es. allowSignalWrites, rimosso in Angular 19; propTypes, ignorato da React 19)\n`);
  } else {
    process.stdout.write(`\n${MARK.ok} ${CONFIG_FILE}  ${cfg.framework.name} ${cfg.framework.version}, runner ${cfg.test?.runner}\n`);
  }
}

(config().subprojects ?? []).forEach((project) => {
  const label = project === '.' ? 'progetto' : project;
  const plan = planPackageScripts(resolveProject(project), config().packageManager, label);
  if (plan) {
    process.stdout.write(`\n${MARK.outdated} ${plan.changes.join('\n  ')}\n     → la skill doctor ti chiede se applicare le correzioni al package.json\n`);
  }
  const notice = npmLockWiringNotice(resolveProject(project), label);
  if (notice) {
    process.stdout.write(`\n${MARK.outdated} ${notice}\n`);
  }
});

// Senza queste regole il classificatore della modalità automatica blocca i comandi
// di aggiornamento: la skill le propone con una domanda, non le scrive da sola.
try {
  const missing = allowRules.status().filter((group) => group.missing.length > 0);
  if (missing.length > 0) {
    process.stdout.write(`\n${MARK.unknown} ${allowRules.settingsPath()}  regole allow mancanti: ${missing.map((group) => group.id).join(', ')}\n     → la skill doctor ti chiede se aggiungerle al settings.json del progetto\n`);
  }
} catch (error) {
  process.stdout.write(`\n${MARK.unknown} ${allowRules.settingsPath()}  non leggibile: ${error.message}\n`);
}

process.stdout.write(toolchain.verdict(rows));

// La diagnosi è la più aggiornata che c'è: la cache che legge l'avvio di
// sessione e `kit-status` si allinea a essa invece di aspettare il giorno dopo.
// Una cache non scrivibile non deve far fallire la diagnosi.
try {
  toolchain.saveCache(rows);
} catch {
  // la diagnosi è già stampata
}
