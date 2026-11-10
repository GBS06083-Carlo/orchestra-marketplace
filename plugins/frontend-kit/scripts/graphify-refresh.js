#!/usr/bin/env node
// Rigenera il grafo graphify dei sottoprogetti dichiarati in
// .claude/frontend-kit.json.
//
//   node graphify-refresh.js                   tutti quelli che hanno un grafo
//   node graphify-refresh.js dls-library       solo quelli indicati
//   node graphify-refresh.js --fast .          sola riestrazione, senza
//                                              potatura né clustering
//
// `--fast` è la modalità dell'hook di sessione; a mano serve il giro completo,
// che è quello che rimette a posto le community dopo un refactor.
//
// I sottoprogetti senza `graphify-out/` vengono saltati: il kit tiene allineato
// un grafo che esiste, non ne costruisce uno al posto di chi lavora.
const path = require('path');
const { config, projectDir, resolveProject } = require('./lib');
const graphify = require('./graphify');

const args = process.argv.slice(2);
const fast = args.includes('--fast');
const named = args.filter((arg) => !arg.startsWith('-'));

function say(line) {
  process.stdout.write(`[graphify] ${new Date().toISOString()} ${line}\n`);
}

if (!graphify.binary()) {
  // In modalità hook il silenzio è corretto: chi non usa graphify non deve
  // vedersi riempire il log da un rebuild che non ha chiesto. A mano, invece,
  // il comando è stato lanciato apposta e deve dire perché non fa nulla.
  if (!fast) {
    process.stderr.write('graphify non è installata: `pipx install graphifyy`.\n');
  }
  process.exit(fast ? 0 : 1);
}

const declared = named.length > 0 ? named : config().subprojects ?? [];
const targets = declared.filter((project) => graphify.hasGraph(resolveProject(project)));

if (targets.length === 0) {
  if (!fast) {
    const where = declared.join(', ');
    process.stderr.write(`Nessun grafo da rigenerare in: ${where}.\nCostruiscine uno con \`graphify extract .\` nel progetto, poi rilancia.\n`);
  }
  process.exit(fast ? 0 : 1);
}

let failed = 0;
targets.forEach((project) => {
  const dir = resolveProject(project);
  const label = project === '.' ? path.basename(projectDir()) : project;
  const result = graphify.refresh(dir, { fast });

  if (result === null) {
    say(`${label}: saltato, un altro rebuild è già in corso`);
    return;
  }
  if (!result.ok) {
    failed += 1;
    say(`${label}: FALLITO — ${result.error}`);
    return;
  }
  const pruned = result.pruned > 0 ? `, ${result.pruned} nodi estranei rimossi` : '';
  say(`${label}: aggiornato${fast ? ' (solo estrazione)' : pruned}`);
});

process.exit(failed > 0 ? 1 : 0);
