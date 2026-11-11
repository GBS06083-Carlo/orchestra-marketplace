// Ricerca dei comandi su Windows. Vedi `index.js`.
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

// `where` può stampare più righe quando il comando compare in più cartelle del
// PATH: la prima è quella che la shell userebbe davvero.
function locate(name) {
  return (run('where', [name]) || '').split(/\r?\n/)[0] || '';
}

// Layout di pipx su Windows: le venv finiscono in `Scripts`, non in `~/.local/bin`.
function fallbacks(name) {
  return [
    path.join(os.homedir(), '.local', 'bin', name),
    path.join(os.homedir(), 'pipx', 'venvs', 'graphifyy', 'Scripts', `${name}.exe`),
  ];
}

function hasCommand(command) {
  return run('where', [command]) !== null;
}

// Su Windows un percorso può anche cambiare drive: allora non è relativo.
function escapes(rel) {
  return rel.startsWith('..') || path.isAbsolute(rel);
}

module.exports = { locate, fallbacks, hasCommand, escapes };
