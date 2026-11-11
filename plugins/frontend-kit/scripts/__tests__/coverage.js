#!/usr/bin/env node
// Misura la copertura della suite con il runner integrato di Node.
// Su ogni sistema esclude l'implementazione dell'altro (scripts/platform).
// Uso: node scripts/__tests__/coverage.js
const { spawnSync } = require('child_process');
const path = require('path');

const PLATFORM_OTHER = process.platform === 'win32' ? 'posix.js' : 'win32.js';
// Soglia per piattaforma: il repository del kit misura il 100% su macOS/Linux.
// Su Windows è ancora da misurare: resta null finché la suite non gira lì.
const THRESHOLD = process.platform === 'win32' ? null : 100;

const root = path.resolve(__dirname, '..', '..');
// Le opzioni vanno prima dei file: dopo il pattern, Node le tratterebbe come file da eseguire.
const thresholds = THRESHOLD === null ? [] : [
  `--test-coverage-lines=${THRESHOLD}`,
  `--test-coverage-branches=${THRESHOLD}`,
  `--test-coverage-functions=${THRESHOLD}`,
];
const args = [
  '--test',
  '--experimental-test-coverage',
  '--test-coverage-include=scripts/**',
  '--test-coverage-exclude=scripts/__tests__/**',
  `--test-coverage-exclude=scripts/platform/${PLATFORM_OTHER}`,
  ...thresholds,
  'scripts/__tests__/unit/*.test.js',
];
const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
process.exit(result.status === null ? 1 : result.status);
