const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { tmpDir, installFakeBin } = require('./fixtures');

const SYSTEM = `${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`;
process.env.HOME = tmpDir('gaps3-home');
const tc = require('../../toolchain');
const setPath = (bin) => { process.env.PATH = `${bin}${path.delimiter}${SYSTEM}`; };

test('caveman: output non JSON non interrompe la diagnosi, versione e stato restano sconosciuti', () => {
  setPath(installFakeBin({ caveman: 'non json\n' }));
  const state = tc.cavemanState();
  assert.strictEqual(state.cliInstalled, true);
  assert.strictEqual(state.version, null);
  assert.strictEqual(state.ready, null);
});

test('caveman: versione e stato pronto letti dal JSON', () => {
  setPath(installFakeBin({ caveman: '{"version":"1.2.3","ready":true}\n' }));
  const state = tc.cavemanState();
  assert.strictEqual(state.version, '1.2.3');
  assert.strictEqual(state.ready, true);
});

test('caveman assente: stato minimo, nessun comando interrogato', () => {
  // PATH senza la cartella di Node: lì npm installa i CLI globali, come caveman.
  process.env.PATH = `${installFakeBin({})}${path.delimiter}/usr/bin${path.delimiter}/bin`;
  const state = tc.cavemanState();
  assert.strictEqual(state.cliInstalled, false);
});

test('graphify con rete: la versione di pipx prevale, un JSON di pipx rotto viene ignorato', () => {
  setPath(installFakeBin({
    graphify: 'graphify 9.9.9\n',
    pipx: '{"venvs":{"graphifyy":{"metadata":{"main_package":{"package_version":"9.9.11"}}}}}',
    curl: '',
  }));
  assert.strictEqual(tc.graphify(true).cli, '9.9.11');
  setPath(installFakeBin({ graphify: 'graphify 9.9.9\n', pipx: '{ rotto', curl: '' }));
  assert.strictEqual(tc.graphify(true).cli, '9.9.9');
});
