const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDir, writeFile, installFakeGraphify } = require('./fixtures');

const project = tmpDir('graph');
process.env.CLAUDE_PROJECT_DIR = project;
installFakeGraphify();
const graphify = require('../../graphify');
const mkGitRepo = (dir) => fs.mkdirSync(path.join(dir, '.git', 'hooks'), { recursive: true });
// refresh lavora solo dove un grafo esiste già: così lo costruisce il chiamante, come nell'uso reale.
const withGraph = (dir) => writeFile(path.join(dir, 'graphify-out', 'graph.json'), JSON.stringify({ nodes: [], links: [] }));

function graphFile(dir) {
  return path.join(dir, 'graphify-out', 'graph.json');
}

test('refresh completo: riestrae, pota il nodo orfano e ricluster', () => {
  const dir = tmpDir('full');
  writeFile(path.join(dir, 'src', 'a.ts'), 'export const a = 1;\n');
  withGraph(dir);
  const result = graphify.refresh(dir, { fast: false });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.pruned, 1);
  const graph = JSON.parse(fs.readFileSync(graphFile(dir), 'utf8'));
  assert.deepStrictEqual(graph.nodes.map((n) => n.id), ['a']);
  assert.deepStrictEqual(graph.links, []);
});

test('refresh --fast: solo estrazione, nessuna potatura', () => {
  const dir = tmpDir('fast');
  writeFile(path.join(dir, 'src', 'a.ts'), 'x\n');
  withGraph(dir);
  const result = graphify.refresh(dir, { fast: true });
  assert.deepStrictEqual(result, { ok: true, pruned: 0, error: null });
  assert.strictEqual(JSON.parse(fs.readFileSync(graphFile(dir), 'utf8')).nodes.length, 2);
});

test('refresh: un errore di graphify viene riportato, non lanciato', () => {
  const dir = tmpDir('err');
  withGraph(dir);
  process.env.FAKE_GRAPHIFY_FAIL = '1';
  try {
    const result = graphify.refresh(dir, { fast: true });
    assert.strictEqual(result.ok, false);
    assert.match(result.error, /boom/);
  } finally {
    delete process.env.FAKE_GRAPHIFY_FAIL;
  }
});

test('lock: un rebuild già in corso (pid vivo) fa restituire null', () => {
  const dir = tmpDir('busy');
  writeFile(path.join(dir, 'graphify-out', '.frontend-kit-refresh.lock'), String(process.pid));
  assert.strictEqual(graphify.refresh(dir, { fast: true }), null);
});

test('lock: un lock di un pid morto non blocca i rebuild successivi', () => {
  const dir = tmpDir('stale');
  withGraph(dir);
  writeFile(path.join(dir, 'graphify-out', '.frontend-kit-refresh.lock'), '999999');
  const result = graphify.refresh(dir, { fast: true });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(fs.existsSync(path.join(dir, 'graphify-out', '.frontend-kit-refresh.lock')), false);
});

test('prune: senza grafo, con JSON rotto o senza liste restituisce 0', () => {
  const none = tmpDir('p-none');
  assert.strictEqual(graphifyPrune(none), 0);
  const broken = tmpDir('p-broken');
  writeFile(graphFile(broken), '{ non json');
  assert.strictEqual(graphifyPrune(broken), 0);
  const shapeless = tmpDir('p-shape');
  writeFile(graphFile(shapeless), JSON.stringify({ nodes: 'no' }));
  assert.strictEqual(graphifyPrune(shapeless), 0);
});

test('prune: nessun nodo da togliere non riscrive il file', () => {
  const dir = tmpDir('p-clean');
  writeFile(path.join(dir, 'src', 'a.ts'), 'x');
  writeFile(graphFile(dir), JSON.stringify({ nodes: [{ id: 'a', source_file: 'src/a.ts' }], links: [] }));
  assert.strictEqual(graphifyPrune(dir), 0);
});

test('prune: gli archi con estremi oggetto (dopo d3) vengono gestiti', () => {
  const dir = tmpDir('p-d3');
  writeFile(path.join(dir, 'src', 'a.ts'), 'x');
  writeFile(graphFile(dir), JSON.stringify({
    nodes: [{ id: 'a', source_file: 'src/a.ts' }, { id: 'ghost' }],
    links: [{ source: { id: 'a' }, target: { id: 'ghost' } }, { source: { id: 'a' }, target: { id: 'a' } }],
  }));
  assert.strictEqual(graphifyPrune(dir), 1);
  const graph = JSON.parse(fs.readFileSync(graphFile(dir), 'utf8'));
  assert.strictEqual(graph.links.length, 1);
});

function graphifyPrune(dir) {
  return graphify.prune(dir);
}

test('targetOf: file inesistente, file generato, grafo stesso, fuori dai sottoprogetti: null', () => {
  const dir = tmpDir('target');
  process.env.CLAUDE_PROJECT_DIR = dir;
  const cfg = { subprojects: ['.'], generated: ['dist'] };
  writeFile(path.join(dir, 'src', 'a.ts'), 'x');
  writeFile(path.join(dir, 'dist', 'b.js'), 'x');
  writeFile(graphFile(dir), '{}');
  assert.strictEqual(graphify.targetOf(path.join(dir, 'nope.ts'), cfg), null);
  assert.strictEqual(graphify.targetOf(path.join(dir, 'dist', 'b.js'), cfg), null);
  assert.strictEqual(graphify.targetOf(graphFile(dir), cfg), null);
});

test('targetOf: senza grafo non costruisce nulla', () => {
  const dir = tmpDir('target-nograph');
  process.env.CLAUDE_PROJECT_DIR = dir;
  writeFile(path.join(dir, 'src', 'a.ts'), 'x');
  assert.strictEqual(graphify.targetOf(path.join(dir, 'src', 'a.ts'), { subprojects: ['.'], generated: [] }), null);
});

test('targetOf: un file di un sottoprogetto con grafo restituisce il sottoprogetto', () => {
  const dir = tmpDir('target-ok');
  process.env.CLAUDE_PROJECT_DIR = dir;
  const cfg = { subprojects: ['apps/web'], generated: [] };
  writeFile(path.join(dir, 'apps', 'web', 'src', 'a.ts'), 'x');
  writeFile(path.join(dir, 'apps', 'web', 'graphify-out', 'graph.json'), '{}');
  assert.strictEqual(graphify.targetOf(path.join(dir, 'apps', 'web', 'src', 'a.ts'), cfg), 'apps/web');
});

test('missingGitHooks: senza repository null; con hook graphify installati lista vuota', () => {
  const none = tmpDir('hooks-none');
  assert.strictEqual(graphify.missingGitHooks(none), null);
  const repo = tmpDir('hooks-ok');
  mkGitRepo(repo);
  for (const name of ['post-commit', 'post-checkout', 'post-merge', 'post-rewrite']) {
    writeFile(path.join(repo, '.git', 'hooks', name), '# graphify\n');
  }
  assert.deepStrictEqual(graphify.missingGitHooks(repo), []);
  fs.unlinkSync(path.join(repo, '.git', 'hooks', 'post-merge'));
  assert.deepStrictEqual(graphify.missingGitHooks(repo), ['post-merge']);
});

test('missingGitHooks: .git come file (worktree) restituisce null', () => {
  const dir = tmpDir('hooks-file');
  writeFile(path.join(dir, '.git'), 'gitdir: altrove');
  assert.strictEqual(graphify.missingGitHooks(dir), null);
});

test('pruneBackups: tiene le ultime N copie per data, lascia le altre cartelle', () => {
  const dir = tmpDir('backups');
  for (const d of ['2026-01-01', '2026-01-02', '2026-01-03']) {
    fs.mkdirSync(path.join(dir, 'graphify-out', d), { recursive: true });
  }
  fs.mkdirSync(path.join(dir, 'graphify-out', 'cache'), { recursive: true });
  assert.deepStrictEqual(graphify.pruneBackups(dir, 1), ['2026-01-02', '2026-01-01']);
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'graphify-out')).sort(), ['2026-01-03', 'cache']);
  assert.deepStrictEqual(graphify.pruneBackups(path.join(dir, 'assente'), 1), []);
});

test('pruneLog: tronca alle ultime righe e lascia il file se è già corto', () => {
  const dir = tmpDir('log');
  const file = path.join(dir, 'rebuild.log');
  fs.writeFileSync(file, ['1', '2', '3', '4', ''].join('\n'));
  assert.strictEqual(graphify.pruneLog(2, file), 2);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '3\n4\n');
  assert.strictEqual(graphify.pruneLog(10, file), 0);
  assert.strictEqual(graphify.pruneLog(2, path.join(dir, 'assente.log')), 0);
});

test('log e graphFile: percorsi attesi, con override da variabile', () => {
  assert.match(graphify.log(), /frontend-kit[\/\\]graphify-rebuild\.log$/);
  assert.strictEqual(graphify.graphFile('/x'), path.join('/x', 'graphify-out', 'graph.json'));
});
