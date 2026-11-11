// Ricerca dei comandi su macOS e Linux. Vedi `index.js`.
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

function run(command, args) {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).trim();
  } catch {
    return null;
  }
}

// Prima riga del risultato di `which`, o '' se il comando non c'è.
function locate(name) {
  return (run('which', [name]) || '').split(/\r?\n/)[0] || '';
}

// Dove pipx mette i binari fuori dal PATH di una shell di login (es. `~/.local/bin`).
function fallbacks(name) {
  return [path.join(os.homedir(), '.local', 'bin', name)];
}

function hasCommand(command) {
  return run('command', ['-v', command]) !== null || run('which', [command]) !== null;
}

// Un percorso relativo che esce dalla radice inizia con `..`.
function escapes(rel) {
  return rel.startsWith('..');
}

module.exports = { locate, fallbacks, hasCommand, escapes };
