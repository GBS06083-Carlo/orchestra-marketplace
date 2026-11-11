#!/usr/bin/env node
// Scrive o integra `.graphifyignore` alla radice del progetto, a partire dalla
// lista `generated` della config: le cartelle che non sono codice sorgente
// (output di build, cache, dipendenze) più il grafo stesso.
//
// Un file esistente non viene riscritto: si aggiungono solo le voci mancanti,
// perché le righe scritte a mano dal team restano sue.
//
//   node graphify-ignore.js            scrive o integra .graphifyignore
const fs = require('fs');
const path = require('path');
const { config, projectDir } = require('./lib');

const HEADER = '# Cartelle che non sono codice sorgente del progetto, dalla config del kit.\n# graphify le salta. Generato da frontend-kit: le righe aggiunte a mano restano.';

// Forma canonica di una voce: senza `/` iniziale, con `/` finale.
function canonical(entry) {
  return `${String(entry).trim().replace(/^\.?\//, '').replace(/\/+$/, '')}/`;
}

function wantedEntries(cfg) {
  const generated = Array.isArray(cfg.generated) ? cfg.generated : [];
  return [...new Set([...generated, 'graphify-out'].map(canonical))];
}

// Restituisce il testo da scrivere e le voci effettivamente aggiunte.
function mergeIgnore(existing, wanted) {
  if (existing === null) {
    return { text: `${HEADER}\n${wanted.join('\n')}\n`, added: wanted };
  }
  const present = new Set(
    existing.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#')).map(canonical),
  );
  const added = wanted.filter((entry) => !present.has(entry));
  if (added.length === 0) {
    return { text: existing, added };
  }
  const sep = existing.endsWith('\n') || existing === '' ? '' : '\n';
  return { text: `${existing}${sep}${added.join('\n')}\n`, added };
}

function run() {
  const file = path.join(projectDir(), '.graphifyignore');
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const { text, added } = mergeIgnore(existing, wantedEntries(config()));
  if (text !== existing) {
    fs.writeFileSync(file, text);
  }
  if (existing === null) {
    process.stdout.write(`.graphifyignore creato con ${added.length} voci.\n`);
  } else if (added.length > 0) {
    process.stdout.write(`.graphifyignore integrato: aggiunte ${added.join(', ')}.\n`);
  } else {
    process.stdout.write('.graphifyignore già completo.\n');
  }
}

if (require.main === module) {
  run();
}

module.exports = { mergeIgnore, wantedEntries, canonical };
