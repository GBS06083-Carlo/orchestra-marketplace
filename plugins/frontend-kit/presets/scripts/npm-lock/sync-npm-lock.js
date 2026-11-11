#!/usr/bin/env node
// Rigenera package-lock.json dal package.json corrente, per le pipeline di
// rilascio che restano su npm anche quando lo sviluppo usa un altro package
// manager (pnpm, yarn, bun).
//
// Senza questo script package-lock.json resta fermo alla prima generazione e
// diverge in silenzio dal lockfile di sviluppo reale, finché la pipeline non
// installa dipendenze vecchie o rotte.
//
// Pensato come script "postinstall" del package.json, così si rigenera a ogni
// install del package manager di sviluppo:
//   "postinstall": "node ./scripts/sync-npm-lock.js"
//
// In Node invece che in bash: gira identico su macOS, Linux e Windows, senza
// bisogno di Git Bash o WSL.
//
// Non fa fallire mai l'install in corso: un lockfile di rilascio disallineato
// è un problema per la pipeline, non per chi sta solo installando le
// dipendenze in locale.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

function has(command) {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const usesOtherManager = ['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb'].some((file) => fs.existsSync(file));

if (!usesOtherManager) {
  console.log('ℹ️  npm è già il package manager di sviluppo: package-lock.json si aggiorna da solo.');
  process.exit(0);
}

if (!has('npm')) {
  console.log('⚠️  npm non è installato: package-lock.json non è stato rigenerato.');
  console.log('   La pipeline di rilascio lo userà comunque: installalo prima del prossimo rilascio.');
  process.exit(0);
}

console.log('🔄 Rigenerazione di package-lock.json per la pipeline di rilascio (npm)...');

// npm gira in una cartella temporanea con solo package.json (e .npmrc, per il
// registry): con node_modules di pnpm, fatto di symlink, l'Arborist di npm
// crasha. Il lockfile viene poi copiato nel progetto.
const workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-lock-'));

try {
  fs.copyFileSync('package.json', path.join(workdir, 'package.json'));
  if (fs.existsSync('.npmrc')) {
    fs.copyFileSync('.npmrc', path.join(workdir, '.npmrc'));
  }
  // --ignore-scripts evita di rilanciare questo stesso postinstall (ricorsione)
  // e qualunque altro lifecycle script: qui serve solo il lockfile, non una
  // install vera.
  execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--loglevel=error'], { cwd: workdir, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  fs.copyFileSync(path.join(workdir, 'package-lock.json'), 'package-lock.json');
  console.log('✅ package-lock.json aggiornato.');
} catch (err) {
  console.log('⚠️  Rigenerazione di package-lock.json fallita: la pipeline di rilascio potrebbe usare un lockfile non aggiornato.');
  // Il motivo va mostrato: senza, un conflitto di peer dipendenze resta invisibile.
  const reason = (err && (err.stderr || err.message) || '').toString().trim();
  if (reason) {
    console.log(reason.split('\n').slice(-12).map((line) => '   ' + line).join('\n'));
  }
} finally {
  fs.rmSync(workdir, { recursive: true, force: true });
}
