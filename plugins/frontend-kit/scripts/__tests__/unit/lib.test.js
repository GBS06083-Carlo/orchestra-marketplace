const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDir, writeFile } = require('./fixtures');

const lib = require('../../lib');

function projectWith(config) {
  const dir = tmpDir('lib');
  process.env.CLAUDE_PROJECT_DIR = dir;
  if (config !== undefined) {
    writeFile(path.join(dir, '.claude', 'frontend-kit.json'), typeof config === 'string' ? config : JSON.stringify(config));
  }
  return dir;
}

function transcript(dir, entries) {
  const file = path.join(dir, 't.jsonl');
  fs.writeFileSync(file, entries.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).join('\n') + '\n');
  return file;
}

const edit = (dir, rel) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: path.join(dir, rel) } }] } });
const bash = (command) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } });
const base = { packageManager: 'pnpm', subprojects: ['.'], test: { runner: 'vitest', command: 'pnpm test' } };

test('pendingTests: un file sorgente modificato senza test è pendente', () => {
  const dir = projectWith(base);
  const t = transcript(dir, [edit(dir, 'src/a.ts')]);
  assert.deepStrictEqual(lib.pendingTests(t), ['.']);
});

test('pendingTests: un test lanciato dopo la modifica la chiude', () => {
  const dir = projectWith(base);
  const t = transcript(dir, [edit(dir, 'src/a.ts'), bash('pnpm test')]);
  assert.deepStrictEqual(lib.pendingTests(t), []);
});

test('pendingTests: una modifica dopo il test la riapre', () => {
  const dir = projectWith(base);
  const t = transcript(dir, [edit(dir, 'src/a.ts'), bash('pnpm test'), edit(dir, 'src/b.ts')]);
  assert.deepStrictEqual(lib.pendingTests(t), ['.']);
});

test('pendingTests: il runner invocato direttamente (vitest) conta come test', () => {
  const dir = projectWith(base);
  const t = transcript(dir, [edit(dir, 'src/a.ts'), bash('npx vitest run')]);
  assert.deepStrictEqual(lib.pendingTests(t), []);
});

test('pendingTests: con sottoprogetti, un test nominato chiude solo quel sottoprogetto', () => {
  const dir = projectWith({ ...base, subprojects: ['apps/web', 'libs/ui'] });
  const t = transcript(dir, [edit(dir, 'apps/web/src/a.ts'), edit(dir, 'libs/ui/src/b.ts'), bash('pnpm test apps/web')]);
  assert.deepStrictEqual(lib.pendingTests(t), ['libs/ui']);
});

test('pendingTests: spec, file non sorgente, righe rotte e voci senza contenuto non contano', () => {
  const dir = projectWith(base);
  const t = transcript(dir, [
    '{ riga rotta',
    edit(dir, 'src/a.spec.ts'),
    edit(dir, 'README.md'),
    { type: 'user', message: { content: [] } },
    { type: 'assistant', message: { content: 'testo' } },
  ]);
  assert.deepStrictEqual(lib.pendingTests(t), []);
});

test('pendingTests: senza transcript o senza comando di test non c\'è nulla da segnalare', () => {
  const dir = projectWith(base);
  assert.deepStrictEqual(lib.pendingTests(path.join(dir, 'assente.jsonl')), []);
  assert.deepStrictEqual(lib.pendingTests(undefined), []);
  const noTest = projectWith({ subprojects: ['.'] });
  const t = transcript(noTest, [edit(noTest, 'src/a.ts')]);
  assert.deepStrictEqual(lib.pendingTests(t), []);
});

test('isConfigured: vero con la config, falso senza', () => {
  const withConf = projectWith(base);
  assert.strictEqual(lib.isConfigured(), true);
  const without = tmpDir('lib-none');
  process.env.CLAUDE_PROJECT_DIR = without;
  assert.strictEqual(lib.isConfigured(), false);
  void withConf;
});

test('projectOf: file fuori dal progetto o senza sottoprogetti dichiarati non è attribuito', () => {
  const dir = projectWith(base);
  assert.strictEqual(lib.projectOf('', { subprojects: ['.'] }), null);
  assert.strictEqual(lib.projectOf(path.join(tmpDir('altrove'), 'x.ts'), { subprojects: ['.'] }), null);
  assert.strictEqual(lib.projectOf(path.join(dir, 'x.ts'), { subprojects: ['apps/web'] }), null);
  assert.strictEqual(lib.projectOf(path.join(dir, 'x.ts'), {}), null);
});

test('configStatus: file assente, illeggibile, chiavi mancanti o valori non ammessi', () => {
  const none = projectWith(undefined);
  assert.deepStrictEqual(lib.configStatus(none), { present: false, error: null, missing: [] });
  const broken = projectWith('{ rotto');
  assert.strictEqual(lib.configStatus(broken).present, true);
  assert.ok(lib.configStatus(broken).error);
  const bad = projectWith({ git: { forge: 'bitbucket' } });
  assert.ok(lib.configStatus(bad).missing.includes('git.forge'));
});

// Workspace multi-repo: la radice elenca i sottoprogetti e dichiara le chiavi
// comuni; le chiavi per progetto stanno nel file di ciascun sottoprogetto.
test('configStatus: nel workspace una chiave per progetto vale se dichiarata in ogni sottoprogetto', () => {
  const root = tmpDir('ws-root');
  process.env.CLAUDE_PROJECT_DIR = root;
  const perProject = { styles: { designSystem: 'dls' }, graphify: { keepVersions: 3, logLines: 2000 }, git: { forge: 'gitlab' } };
  const rootConfig = { framework: { name: 'angular', version: 20 }, packageManager: 'pnpm', subprojects: ['a', 'b'], test: { runner: 'jest', command: 'pnpm test' }, lint: 'pnpm lint', build: 'pnpm build', i18n: { dir: 'src/assets/i18n', reference: 'it-IT.json' }, styles: { varPrefix: '--x', requireFallback: true }, docs: { jsdoc: true, generate: null, dir: 'documents' }, git: { protectedBranches: { commit: [], push: [] } }, generated: [], credentials: [] };
  writeFile(path.join(root, '.claude', 'frontend-kit.json'), JSON.stringify(rootConfig));
  writeFile(path.join(root, 'a', '.claude', 'frontend-kit.json'), JSON.stringify(perProject));
  writeFile(path.join(root, 'b', '.claude', 'frontend-kit.json'), JSON.stringify(perProject));
  assert.deepStrictEqual(lib.configStatus(root).missing, []);

  writeFile(path.join(root, 'b', '.claude', 'frontend-kit.json'), JSON.stringify({ ...perProject, git: {} }));
  const missing = lib.configStatus(root).missing;
  assert.ok(missing.includes('git.forge'), 'il forge manca in un sottoprogetto: va segnalato');
  assert.ok(!missing.includes('styles.designSystem'), 'designSystem è dichiarato in tutti i sottoprogetti');
});

test('normalize: il vecchio campo preset viene tradotto, e framework resta atomico', () => {
  const legacy = lib.normalize({ preset: 'angular-vitest', packageManager: 'pnpm' });
  assert.strictEqual(legacy.framework.name, 'angular');
  assert.strictEqual(legacy.test.runner, 'vitest');
  assert.strictEqual(legacy.preset, undefined);
  const framework = lib.normalize({ framework: { name: 'react', version: '18' } });
  assert.deepStrictEqual(framework.framework, { name: 'react', version: 18 });
});

test('testCommandPattern riconosce pnpm test e vitest', () => {
  const pattern = lib.testCommandPattern({ packageManager: 'pnpm', test: { runner: 'vitest', command: 'pnpm test' } });
  assert.ok(pattern.test('pnpm test'));
  assert.ok(pattern.test('pnpm run test'));
  assert.ok(pattern.test('npx vitest run'));
  assert.ok(!pattern.test('git status'));
});

test('testCommandPattern ritorna null senza runner né comando', () => {
  assert.strictEqual(lib.testCommandPattern({}), null);
});

test('normalizeTestCommand toglie il prefisso rtk e il cd iniziale', () => {
  assert.strictEqual(lib.normalizeTestCommand('rtk pnpm test'), 'pnpm test');
  assert.strictEqual(lib.normalizeTestCommand('cd packages/app && pnpm test'), 'pnpm test');
  assert.strictEqual(lib.normalizeTestCommand('  cd a && rtk pnpm test  '), 'pnpm test');
});

test('normalizeTestCommand toglie il wrapper caveman shrink, con percorso quotato, bare o con spazi', () => {
  assert.strictEqual(lib.normalizeTestCommand("'/usr/local/bin/caveman' shrink -- pnpm test"), 'pnpm test');
  assert.strictEqual(lib.normalizeTestCommand('"/usr/local/bin/caveman" shrink -- pnpm test'), 'pnpm test');
  assert.strictEqual(lib.normalizeTestCommand('/usr/local/bin/caveman shrink -- pnpm test'), 'pnpm test');
  assert.strictEqual(lib.normalizeTestCommand('caveman shrink -- pnpm test'), 'pnpm test');
  assert.strictEqual(lib.normalizeTestCommand("'/Users/Some Name/bin/caveman' shrink -- pnpm test"), 'pnpm test');
});

test('normalizeTestCommand toglie wrapper combinati, in qualsiasi ordine', () => {
  assert.strictEqual(lib.normalizeTestCommand("cd a && '/usr/local/bin/caveman' shrink -- rtk pnpm test"), 'pnpm test');
  assert.strictEqual(lib.normalizeTestCommand("rtk '/usr/local/bin/caveman' shrink -- pnpm test"), 'pnpm test');
});

test('normalizeTestCommand non tocca un comando che cita caveman senza wrapparlo', () => {
  assert.strictEqual(lib.normalizeTestCommand('pnpm test caveman'), 'pnpm test caveman');
  assert.strictEqual(lib.normalizeTestCommand('caveman setup --json'), 'caveman setup --json');
});

test('normalizeTestCommand lascia invariato un comando semplice', () => {
  assert.strictEqual(lib.normalizeTestCommand('node scripts/run.js --flag'), 'node scripts/run.js --flag');
});

test('parseLcov somma più file', () => {
  const text = 'SF:a.js\nFNF:2\nFNH:1\nBRF:4\nBRH:3\nLF:10\nLH:9\nend_of_record\nSF:b.js\nFNF:2\nFNH:2\nBRF:4\nBRH:4\nLF:10\nLH:10\nend_of_record\n';
  assert.deepStrictEqual(lib.parseLcov(text), { lines: 95, branches: 87.5, functions: 75 });
});

test('parseLcov ritorna null su testo vuoto', () => {
  assert.strictEqual(lib.parseLcov(''), null);
});

test('parseLcov ritorna null con totali a zero', () => {
  assert.strictEqual(lib.parseLcov('SF:a.js\nFNF:0\nFNH:0\nBRF:0\nBRH:0\nLF:0\nLH:0\nend_of_record\n'), null);
});

test('parseLcov conta come 100 una metrica senza elementi', () => {
  assert.deepStrictEqual(lib.parseLcov('SF:a.js\nFNF:1\nFNH:1\nBRF:0\nBRH:0\nLF:2\nLH:1\nend_of_record\n'), { lines: 50, branches: 100, functions: 100 });
});
