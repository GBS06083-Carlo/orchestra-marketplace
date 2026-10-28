// Diagnosi leggibile della toolchain del kit, per la skill fe-kit-doctor.
//
// Stampa e basta: nessun comando viene eseguito qui. I comandi proposti sono
// quelli che l'utente deciderà se lanciare, dopo averli visti.
const toolchain = require('./toolchain');

const MARK = { ok: '✔', outdated: '↑', missing: '✖', unknown: '?' };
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

const todo = toolchain.actionable(rows);
process.stdout.write(
  todo.length === 0
    ? '\nNulla da fare.\n'
    : `\n${todo.length} da sistemare. Nessun comando è stato eseguito: chiedi conferma prima di lanciarli.\n`,
);
