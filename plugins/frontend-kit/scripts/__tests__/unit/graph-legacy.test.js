// Gestione del grafo graphify: potatura dei nodi, lock dei rebuild, hook git,
// decisione di quale sottoprogetto rigenerare, copie datate e log.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDir, writeFile } = require('./fixtures');
const { project } = require('./suite-helpers');

const graphify = require('../../graphify');
const toolchain = require('../../toolchain');

// Cartella di progetto a sé, con i file indicati (oggetti serializzati in JSON).
function scratch(prefix, files) {
  const dir = tmpDir(prefix);
  Object.keys(files).forEach((relative) => {
    writeFile(path.join(dir, relative), typeof files[relative] === 'string' ? files[relative] : JSON.stringify(files[relative]));
  });
  return dir;
}

// --- potatura ---------------------------------------------------------------------

function pruneFixture() {
  return scratch('potatura', {
    'src/vivo.ts': 'export const vivo = 1;',
    'graphify-out/graph.json': {
      nodes: [
        { id: 'vivo', source_file: 'src/vivo.ts' },
        { id: 'cancellato', source_file: 'src/sparito.ts' },
        { id: 'ref_libreria', source_file: '' },
        { id: 'decoratore' },
      ],
      links: [
        { source: 'vivo', target: 'cancellato' },
        { source: 'vivo', target: 'vivo' },
        { source: { id: 'vivo' }, target: { id: 'ref_libreria' } },
      ],
    },
  });
}

test('prune: rimuove i nodi senza file nel progetto', () => {
  assert.strictEqual(graphify.prune(pruneFixture()), 3);
});

test('prune: tiene i nodi con un file che esiste', () => {
  const dir = pruneFixture();
  graphify.prune(dir);
  const kept = JSON.parse(fs.readFileSync(path.join(dir, 'graphify-out', 'graph.json'), 'utf8')).nodes;
  assert.deepStrictEqual(kept.map((node) => node.id), ['vivo']);
});

// Dopo un passaggio in d3 gli estremi di un arco sono nodi, non id: leggerli in
// un modo solo lascerebbe archi appesi a nodi che non ci sono più.
test('prune: scarta gli archi verso i nodi rimossi, anche in forma di oggetto', () => {
  const dir = pruneFixture();
  graphify.prune(dir);
  const links = JSON.parse(fs.readFileSync(path.join(dir, 'graphify-out', 'graph.json'), 'utf8')).links;
  assert.strictEqual(links.length, 1);
});

test('prune: su un grafo già pulito non tocca nulla', () => {
  const dir = pruneFixture();
  graphify.prune(dir);
  assert.strictEqual(graphify.prune(dir), 0);
});

test('prune: senza grafo non fallisce', () => {
  assert.strictEqual(graphify.prune(scratch('senza-grafo', { 'src/a.ts': '' })), 0);
});

// --- lock dei rebuild ---------------------------------------------------------------

test('withLock: entra quando è libero', () => {
  const dir = scratch('lock-free', { 'graphify-out/graph.json': { nodes: [], links: [] } });
  assert.strictEqual(graphify.withLock(dir, () => 'fatto'), 'fatto');
});

test('withLock: rilascia all\'uscita, il giro successivo entra di nuovo', () => {
  const dir = scratch('lock-release', { 'graphify-out/graph.json': { nodes: [], links: [] } });
  graphify.withLock(dir, () => 'primo');
  assert.strictEqual(graphify.withLock(dir, () => 'secondo'), 'secondo');
});

test('withLock: non entra se un altro rebuild è vivo', () => {
  const dir = scratch('lock-busy', { 'graphify-out/graph.json': { nodes: [], links: [] } });
  writeFile(path.join(dir, 'graphify-out', '.frontend-kit-refresh.lock'), String(process.pid));
  assert.strictEqual(graphify.withLock(dir, () => 'fatto'), null);
});

// Un lock lasciato indietro da un processo ucciso non deve bloccare per sempre.
test('withLock: scavalca il lock di un processo morto', () => {
  const dir = scratch('lock-orphan', { 'graphify-out/graph.json': { nodes: [], links: [] } });
  writeFile(path.join(dir, 'graphify-out', '.frontend-kit-refresh.lock'), '999999');
  assert.strictEqual(graphify.withLock(dir, () => 'fatto'), 'fatto');
});

// --- hook git di graphify -------------------------------------------------------------

test('missingGitHooks: fuori da un repository non propone nulla', () => {
  assert.strictEqual(graphify.missingGitHooks(scratch('senza-git', { 'src/a.ts': '' })), null);
});

test('missingGitHooks: repository senza hook li elenca tutti', () => {
  const dir = scratch('con-git', { '.git/config': '', 'src/a.ts': '' });
  assert.strictEqual(graphify.missingGitHooks(dir).length, Object.keys(graphify.GIT_HOOKS).length);
});

test('missingGitHooks: riconosce gli hook già installati', () => {
  const dir = scratch('hooks-ok', { '.git/config': '' });
  fs.mkdirSync(path.join(dir, '.git', 'hooks'), { recursive: true });
  Object.keys(graphify.GIT_HOOKS).forEach((name) => {
    fs.writeFileSync(path.join(dir, '.git', 'hooks', name), '# graphify-hook-start\n');
  });
  assert.deepStrictEqual(graphify.missingGitHooks(dir), []);
  fs.unlinkSync(path.join(dir, '.git', 'hooks', 'post-merge'));
  assert.deepStrictEqual(graphify.missingGitHooks(dir), ['post-merge']);
});

// --- quale sottoprogetto rigenerare ------------------------------------------------------

const conGrafo = () => {
  const dir = scratch('target', {
    'src/app.ts': '',
    'dist/app.js': '',
    'graphify-out/graph.json': '{"nodes":[],"links":[]}',
    'src/stile.scss': '',
  });
  return dir;
};

test('targetOf: un sorgente fa rigenerare il sottoprogetto con grafo', () => {
  const dir = conGrafo();
  const progetti = { subprojects: ['.'], generated: ['dist', 'node_modules'] };
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.strictEqual(graphify.targetOf(path.join(dir, 'src', 'app.ts'), progetti), '.');
});

test('targetOf: uno stile fa rigenerare il sottoprogetto con grafo', () => {
  const dir = conGrafo();
  const progetti = { subprojects: ['.'], generated: ['dist', 'node_modules'] };
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.strictEqual(graphify.targetOf(path.join(dir, 'src', 'stile.scss'), progetti), '.');
});

test('targetOf: un file generato non fa nulla', () => {
  const dir = conGrafo();
  const progetti = { subprojects: ['.'], generated: ['dist', 'node_modules'] };
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.strictEqual(graphify.targetOf(path.join(dir, 'dist', 'app.js'), progetti), null);
});

test('targetOf: il grafo stesso non fa nulla, sarebbe un ciclo', () => {
  const dir = conGrafo();
  const progetti = { subprojects: ['.'], generated: ['dist', 'node_modules'] };
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.strictEqual(graphify.targetOf(path.join(dir, 'graphify-out', 'graph.json'), progetti), null);
});

test('targetOf: un file che non esiste più non fa nulla', () => {
  const dir = conGrafo();
  const progetti = { subprojects: ['.'], generated: ['dist', 'node_modules'] };
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.strictEqual(graphify.targetOf(path.join(dir, 'src', 'sparito.ts'), progetti), null);
});

test('targetOf: fuori dai sottoprogetti dichiarati non fa nulla', () => {
  const dir = conGrafo();
  const progetti = { subprojects: ['apps/web'], generated: [] };
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.strictEqual(graphify.targetOf(path.join(dir, 'src', 'app.ts'), progetti), null);
});

// Il kit tiene allineato un grafo che esiste, non ne costruisce uno: senza
// `graphify-out/` l'hook deve restare zitto.
test('targetOf: senza grafo non costruisce nulla', () => {
  const dir = scratch('target-nograph', { 'src/app.ts': '' });
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.strictEqual(graphify.targetOf(path.join(dir, 'src', 'app.ts'), { subprojects: ['.'], generated: [] }), null);
});

test('graphifyHookRows: senza grafo il kit segnala il grafo da generare', () => {
  const dir = scratch('hookrows', { 'src/app.ts': '' });
  process.env.CLAUDE_PROJECT_DIR = dir;
  const rows = toolchain.graphifyHookRows({ subprojects: ['.'] });
  assert.ok(rows.some((row) => row.level === 'missing' && /graphify update \.\)?$/.test(row.fix)));
});

// --- copie datate e log ------------------------------------------------------------------

test('pruneBackups: senza un intero positivo non cancella nulla', () => {
  const root = tmpDir('bak-zero');
  ['2026-10-07', '2026-10-08', '2026-11-04', '2026-11-05', '2026-11-10'].forEach((d) => fs.mkdirSync(path.join(root, 'graphify-out', d), { recursive: true }));
  fs.mkdirSync(path.join(root, 'graphify-out', 'cache'), { recursive: true });
  assert.strictEqual(graphify.pruneBackups(root, undefined).length, 0);
  assert.strictEqual(graphify.pruneBackups(root, 0).length, 0);
  assert.strictEqual(fs.readdirSync(path.join(root, 'graphify-out')).length, 6);
});

test('pruneBackups: tiene le ultime N per data', () => {
  const root = tmpDir('bak-keep');
  ['2026-10-07', '2026-10-08', '2026-11-04', '2026-11-05', '2026-11-10'].forEach((d) => fs.mkdirSync(path.join(root, 'graphify-out', d), { recursive: true }));
  assert.deepStrictEqual(graphify.pruneBackups(root, 2), ['2026-11-04', '2026-10-08', '2026-10-07']);
});

test('pruneBackups: lascia le copie recenti e le cartelle non datate', () => {
  const root = tmpDir('bak-rest');
  ['2026-10-07', '2026-10-08', '2026-11-04', '2026-11-05', '2026-11-10'].forEach((d) => fs.mkdirSync(path.join(root, 'graphify-out', d), { recursive: true }));
  fs.mkdirSync(path.join(root, 'graphify-out', 'cache'), { recursive: true });
  graphify.pruneBackups(root, 2);
  assert.deepStrictEqual(fs.readdirSync(path.join(root, 'graphify-out')).sort(), ['2026-11-05', '2026-11-10', 'cache']);
});

test('pruneLog: tiene le ultime N righe', () => {
  const file = path.join(tmpDir('log-keep'), 'rebuild.log');
  fs.writeFileSync(file, Array.from({ length: 10 }, (_, i) => `riga ${i + 1}`).join('\n') + '\n');
  assert.strictEqual(graphify.pruneLog(3, file), 7);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'riga 8\nriga 9\nriga 10\n');
});

test('pruneLog: senza un intero positivo non tocca il file', () => {
  const file = path.join(tmpDir('log-none'), 'rebuild.log');
  fs.writeFileSync(file, 'x\ny\n');
  assert.strictEqual(graphify.pruneLog(undefined, file), 0);
  assert.strictEqual(graphify.pruneLog(0, file), 0);
});

void project;
