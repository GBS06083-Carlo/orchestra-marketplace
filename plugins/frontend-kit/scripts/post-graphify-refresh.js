const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { readInput, projectDir, exitUnlessConfigured } = require('./lib');

exitUnlessConfigured();
const graphify = require('./graphify');

// Tiene `graphify-out/graph.json` al passo con le modifiche, così un'analisi di
// architettura parte dal codice di adesso e non da quello dell'ultimo commit.
// Senza, il grafo si aggiorna solo quando scattano i git hook di graphify, e
// nel mezzo di una sessione di lavoro è esattamente il momento in cui serve
// aggiornato.
//
// Gira staccato e muto: il rebuild non deve far aspettare la sessione, e il suo
// esito si legge nel log, non qui. Un hook che riporta un errore su cui chi
// scrive codice non può fare nulla è solo rumore in mezzo al lavoro.
const input = readInput();
const filePath = (input.tool_input && input.tool_input.file_path) || '';
const project = graphify.binary() ? graphify.targetOf(filePath) : null;
if (!project) {
  process.exit(0);
}

const log = graphify.log();
fs.mkdirSync(path.dirname(log), { recursive: true });
const out = fs.openSync(log, 'a');

const child = spawn(process.execPath, [path.join(__dirname, 'graphify-refresh.js'), '--fast', project], {
  cwd: projectDir(),
  detached: true,
  stdio: ['ignore', out, out],
});
child.unref();

process.exit(0);
