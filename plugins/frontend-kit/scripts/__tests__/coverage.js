#!/usr/bin/env node
// Misura la copertura della suite con il runner integrato di Node.
// Su ogni sistema esclude l'implementazione dell'altro (scripts/platform).
// Uso: node scripts/__tests__/coverage.js
const { spawnSync } = require('child_process');
const path = require('path');

const PLATFORM_OTHER = process.platform === 'win32' ? 'posix.js' : 'win32.js';
// Soglia per piattaforma. Su Windows è ancora da misurare: resta null finché
// la suite non gira lì.
const THRESHOLD = process.platform === 'win32' ? null : 95;

const root = path.resolve(__dirname, '..', '..');
const args = [
  '--test',
  '--experimental-test-coverage',
  '--test-coverage-include=scripts/**',
  '--test-coverage-exclude=scripts/__tests__/**',
  `--test-coverage-exclude=scripts/platform/${PLATFORM_OTHER}`,
  'scripts/__tests__/unit/*.test.js',
];
if (THRESHOLD !== null) {
  args.push(`--test-coverage-lines=${THRESHOLD}`, `--test-coverage-branches=${THRESHOLD}`, `--test-coverage-functions=${THRESHOLD}`);
}
const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
process.exit(result.status === null ? 1 : result.status);
