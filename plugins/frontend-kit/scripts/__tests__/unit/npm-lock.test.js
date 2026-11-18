// Script di sincronizzazione di package-lock.json (presets/scripts/npm-lock):
// eseguito come processo figlio nella cartella di un progetto di prova, come
// lo lancia lo script "version". I casi di rete sono chiusi in locale: il
// registry è una porta che rifiuta la connessione, e il progetto di successo
// non ha dipendenze.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir, writeFile } = require('./fixtures');

const SCRIPTS = path.resolve(__dirname, '..', '..');
const PLUGIN = path.resolve(SCRIPTS, '..');
const SYNC = path.join(PLUGIN, 'presets', 'scripts', 'npm-lock', 'sync-npm-lock.js');

function syncIn(dir, env = process.env) {
  return spawnSync(process.execPath, [SYNC], { cwd: dir, env, encoding: 'utf8', timeout: 120000 });
}

function project(files) {
  const dir = tmpDir('npmlock');
  writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', version: '1.0.0', ...files.pkg }, null, 2));
  if (files.marker) {
    writeFile(path.join(dir, files.marker), '');
  }
  if (files.npmrc) {
    writeFile(path.join(dir, '.npmrc'), files.npmrc);
  }
  return dir;
}

test('npm-lock: con npm come package manager lo script non tocca il lockfile', () => {
  const dir = project({});
  try {
    const res = syncIn(dir);
    assert.strictEqual(res.status, 0);
    assert.match(res.stdout, /package-lock.json si aggiorna da solo/);
    assert.strictEqual(fs.existsSync(path.join(dir, 'package-lock.json')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('npm-lock: senza npm sul PATH il rilascio si ferma con exit code 1', () => {
  const dir = project({ marker: 'pnpm-lock.yaml' });
  const emptyPath = tmpDir('nopath');
  try {
    const res = syncIn(dir, { ...process.env, PATH: emptyPath });
    assert.strictEqual(res.status, 1);
    assert.match(res.stderr, /npm non è installato/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(emptyPath, { recursive: true, force: true });
  }
});

test('npm-lock: con pnpm rigenera package-lock.json dal package.json', () => {
  const dir = project({ marker: 'pnpm-lock.yaml' });
  try {
    const res = syncIn(dir);
    assert.strictEqual(res.status, 0, res.stderr);
    assert.match(res.stdout, /package-lock.json aggiornato/);
    const lock = JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8'));
    assert.strictEqual(lock.name, 'app');
    assert.strictEqual(lock.version, '1.0.0');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('npm-lock: se npm non riesce a rigenerare il lockfile il rilascio si interrompe', () => {
  const dir = project({
    marker: 'yarn.lock',
    pkg: { dependencies: { 'fk-pacchetto-inesistente': '1.0.0' } },
    npmrc: 'registry=http://127.0.0.1:9/\nfetch-retries=0\n',
  });
  try {
    const res = syncIn(dir);
    assert.strictEqual(res.status, 1);
    assert.match(res.stderr, /rilascio è interrotto/);
    assert.strictEqual(fs.existsSync(path.join(dir, 'package-lock.json')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
