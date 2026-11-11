const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { tmpDir, writeFile } = require('./fixtures');

// Home isolata con il registro dei plugin: PLUGINS_HOME si calcola al caricamento.
const home = tmpDir('gaps4-home');
process.env.HOME = home;
const tc = require('../../toolchain');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

// Sorgente del marketplace: repository con un remote bare, già allineato.
function marketplaceSource(version) {
  const remote = tmpDir('gaps4-remote');
  git(remote, 'init', '--bare', '-q', '-b', 'main');
  const src = tmpDir('gaps4-src');
  git(src, 'init', '-q', '-b', 'main');
  git(src, 'config', 'user.email', 't@t');
  git(src, 'config', 'user.name', 't');
  writeFile(path.join(src, 'plugins', 'frontend-kit', '.claude-plugin', 'plugin.json'), JSON.stringify({ version }));
  git(src, 'add', '-A');
  git(src, 'commit', '-q', '-m', 'init');
  git(src, 'remote', 'add', 'origin', remote);
  git(src, 'push', '-q', '-u', 'origin', 'main');
  // registro: il plugin è installato dal marketplace "market", sorgente in src
  writeFile(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'frontend-kit@market': [{}] } }));
  writeFile(path.join(home, '.claude', 'plugins', 'known_marketplaces.json'), JSON.stringify({ market: { installLocation: src } }));
  return { src, remote };
}

test('kit: sorgente allineata al remoto, versione sorgente letta, nessun aggiornamento', () => {
  const { src } = marketplaceSource('9.9.9');
  const state = tc.kit(true);
  assert.strictEqual(state.source, '9.9.9');
  assert.strictEqual(state.marketplace, 'market');
  assert.strictEqual(state.behindOrigin, false);
  void src;
});

test('kit: un commit nuovo sul remoto fa risultare la sorgente indietro', () => {
  const { src, remote } = marketplaceSource('9.9.9');
  const other = tmpDir('gaps4-other');
  git(other, 'clone', '-q', remote, '.');
  git(other, 'config', 'user.email', 't@t');
  git(other, 'config', 'user.name', 't');
  writeFile(path.join(other, 'nuovo.txt'), 'x');
  git(other, 'add', '-A');
  git(other, 'commit', '-q', '-m', 'nuovo');
  git(other, 'push', '-q', 'origin', 'main');
  assert.strictEqual(tc.kit(true).behindOrigin, true);
  void src;
});

test('kit: senza upstream il confronto non si fa, senza controllo remoto non si interroga la rete', () => {
  const { src } = marketplaceSource('9.9.9');
  git(src, 'checkout', '-q', '-b', 'solo-locale');
  assert.strictEqual(tc.kit(true).behindOrigin, null);
  assert.strictEqual(tc.kit(false).behindOrigin, null);
});

test('kit: il plugin non installato o la sorgente sparita non producono confronti', () => {
  writeFile(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: {} }));
  const state = tc.kit(true);
  assert.strictEqual(state.marketplace, null);
  assert.strictEqual(state.source, null);
  writeFile(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'frontend-kit@market': [{}] } }));
  writeFile(path.join(home, '.claude', 'plugins', 'known_marketplaces.json'), JSON.stringify({ market: { installLocation: path.join(home, 'non-esiste') } }));
  assert.strictEqual(tc.kit(true).sourceDir, null);
});
