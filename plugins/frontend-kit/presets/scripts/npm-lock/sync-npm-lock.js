#!/usr/bin/env node
// Rigenera package-lock.json dal package.json corrente, per le pipeline di
// rilascio che restano su npm anche quando lo sviluppo usa un altro package
// manager (pnpm, yarn, bun).
//
// Senza questo script package-lock.json resta fermo alla prima generazione e
// diverge in silenzio dal lockfile di sviluppo reale, finché la pipeline non
// installa dipendenze vecchie o rotte.
//
// Pensato per lo script "version" del package.json, che gira al rilascio dopo
// il bump e prima del commit di versione:
//   "version": "... && node ./scripts/sync-npm-lock.js && git add package-lock.json"
// Non va in "postinstall": la risoluzione npm completa può essere lenta e non
// deve bloccare lo sviluppo a ogni install.
//
// In Node invece che in bash: gira identico su macOS, Linux e Windows, senza
// bisogno di Git Bash o WSL.
//
// Fallisce con exit code 1 se non riesce a rigenerare il lockfile: un rilascio
// con package-lock.json non aggiornato verrebbe pubblicato in silenzio.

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
  console.error('❌ npm non è installato: impossibile rigenerare package-lock.json per il rilascio.');
  process.exit(1);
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
  // --ignore-scripts: qui serve solo il lockfile, non una install vera.
  // --prefer-online: senza, npm riusa packument in cache più vecchi di versioni
  // già pubblicate e non le trova (ETARGET).
  // --loglevel=error e non --silent: con --silent npm tace anche gli errori.
  // shell su win32: npm è npm.cmd, che execFileSync non avvia senza shell.
  // timeout: un blocco del registry fallisce il rilascio invece di sospenderlo.
  execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--prefer-online', '--loglevel=error'], {
    cwd: workdir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    timeout: 300000,
  });
  fs.copyFileSync(path.join(workdir, 'package-lock.json'), 'package-lock.json');
  console.log('✅ package-lock.json aggiornato.');
} catch {
  console.error('❌ Rigenerazione di package-lock.json fallita: il rilascio è interrotto.');
  process.exitCode = 1;
} finally {
  fs.rmSync(workdir, { recursive: true, force: true });
}
