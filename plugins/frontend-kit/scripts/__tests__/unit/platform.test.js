const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const os = require('node:os');

// Questa piattaforma è macOS o Linux: il selettore deve caricare l'implementazione POSIX.
const posix = require('../../platform/posix');
const selected = require('../../platform');

test('platform: su questa piattaforma si carica l\'implementazione POSIX', () => {
  assert.strictEqual(selected.locate, posix.locate);
  assert.strictEqual(selected.hasCommand, posix.hasCommand);
});

test('posix.locate: un comando presente restituisce il suo percorso, uno assente stringa vuota', () => {
  assert.ok(posix.locate('node').endsWith('node'));
  assert.strictEqual(posix.locate('comando-che-non-esiste-xyz'), '');
});

test('posix.fallbacks: il binario di pipx in ~/.local/bin', () => {
  assert.deepStrictEqual(posix.fallbacks('graphify'), [path.join(os.homedir(), '.local', 'bin', 'graphify')]);
});

test('posix.hasCommand: presente vero, assente falso', () => {
  assert.strictEqual(posix.hasCommand('node'), true);
  assert.strictEqual(posix.hasCommand('comando-che-non-esiste-xyz'), false);
});
