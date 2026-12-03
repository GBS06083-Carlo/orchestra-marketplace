#!/usr/bin/env node
// Misura la copertura della suite con il runner integrato di Node.
// Su ogni sistema esclude l'implementazione dell'altro (scripts/platform).
// Uso: node scripts/__tests__/coverage.js
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const { TEST_LCOV_FILE } = require('../lib');

const PLATFORM_OTHER = process.platform === 'win32' ? 'posix.js' : 'win32.js';
// Soglia per piattaforma: 95% su macOS/Linux. Su Windows è ancora da misurare:
// resta null finché la suite non gira lì.
const THRESHOLD = process.platform === 'win32' ? null : 95;

const root = path.resolve(__dirname, '..', '..');
// Il progetto è due livelli sopra il plugin: è lì che il mod kit-status cerca l'lcov.
const lcovFile = path.resolve(root, '..', '..', TEST_LCOV_FILE);
fs.mkdirSync(path.dirname(lcovFile), { recursive: true });
// Le opzioni vanno prima dei file: dopo il pattern, Node le tratterebbe come file da eseguire.
const thresholds = THRESHOLD === null ? [] : [
  `--test-coverage-lines=${THRESHOLD}`,
  `--test-coverage-branches=${THRESHOLD}`,
  `--test-coverage-functions=${THRESHOLD}`,
];
const args = [
  '--test',
  '--experimental-test-coverage',
  // L'output a video resta; l'lcov è per l'hook che registra l'esito.
  '--test-reporter=spec',
  '--test-reporter-destination=stdout',
  '--test-reporter=lcov',
  `--test-reporter-destination=${lcovFile}`,
  // In serie: i binari finti dei test sono script Node, e con molti processi in
  // parallelo il primo avvio supera il timeout di 5 s di `sh()` in toolchain.js.
  '--test-concurrency=1',
  '--test-coverage-include=scripts/**',
  '--test-coverage-exclude=scripts/__tests__/**',
  `--test-coverage-exclude=scripts/platform/${PLATFORM_OTHER}`,
  ...thresholds,
  'scripts/__tests__/unit/*.test.js',
];
const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
process.exit(result.status === null ? 1 : result.status);
