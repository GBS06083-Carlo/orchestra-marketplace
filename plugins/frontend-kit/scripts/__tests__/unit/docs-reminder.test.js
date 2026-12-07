// Promemoria pre-commit sui documenti scritti a mano che citano file di codice
// presenti nel commit e non sono nel commit.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { writeFile } = require('./fixtures');
const { configure, gitRepo, runHook, additionalContext } = require('./hooks-helpers');
const { docsToReview } = require('../../docs-check');

const commit = (dir) => runHook('pre-commit-reminder.js', { tool_name: 'Bash', tool_input: { command: 'git commit -m x' }, cwd: dir }, { dir });

// Repository con un documento già committato e un file di codice in staging.
function repo(prefix, doc, code = 'record-test-result.js', overrides = {}) {
  const { dir, git } = gitRepo(prefix);
  configure(dir, overrides);
  writeFile(path.join(dir, 'README.md'), doc);
  git('add', '-A');
  git('commit', '-q', '-m', 'doc');
  writeFile(path.join(dir, 'scripts', code), 'x');
  git('add', '-A');
  return { dir, git };
}

test('docs: un documento che cita il file nel commit viene segnalato', () => {
  const { dir } = repo('dr-cita', 'Lo scrive `record-test-result.js` nella radice.\n');
  const text = additionalContext(commit(dir).stdout);
  assert.match(text, /Documenti che citano file di questo commit/);
  assert.match(text, /README\.md \(cita record-test-result\.js\)/);
  assert.match(text, /si rigenera solo in release/);
});

test('docs: il documento già nel commit non viene segnalato', () => {
  const { dir, git } = repo('dr-staged', 'Cita `record-test-result.js`.\n');
  writeFile(path.join(dir, 'README.md'), 'Cita `record-test-result.js`, aggiornato.\n');
  git('add', '-A');
  assert.doesNotMatch(additionalContext(commit(dir).stdout), /Documenti che citano/);
});

test('docs: si cita anche lo stem se è specifico, non se è generico', () => {
  const specific = repo('dr-stem', 'Vedi record-test-result e basta.\n');
  assert.match(additionalContext(commit(specific.dir).stdout), /Documenti che citano/);
  const generic = repo('dr-generic', 'La config e gli utils servono.\n', 'utils.js');
  assert.doesNotMatch(additionalContext(commit(generic.dir).stdout), /Documenti che citano/);
});

test('docs: un nome dentro un altro identificatore non conta', () => {
  const { dir } = repo('dr-parola', 'Vedi my-record-test-result.js.old e record-test-results.js\n');
  assert.doesNotMatch(additionalContext(commit(dir).stdout), /Documenti che citano/);
});

test('docs: uno spec nel commit non fa cercare documenti', () => {
  const { dir } = repo('dr-spec', 'Cita record-test-result.spec.js.\n', 'record-test-result.spec.js');
  assert.doesNotMatch(additionalContext(commit(dir).stdout) || '', /Documenti che citano/);
});

test('docs: la documentazione generata non viene proposta', () => {
  const { dir, git } = repo('dr-gen', 'Niente qui.\n', 'record-test-result.js', { docs: { jsdoc: true, generate: 'pnpm doc', dir: 'documentation' } });
  writeFile(path.join(dir, 'documentation', 'api.md'), 'Cita record-test-result.js\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'gen');
  writeFile(path.join(dir, 'scripts', 'record-test-result.js'), 'y');
  git('add', '-A');
  assert.doesNotMatch(additionalContext(commit(dir).stdout), /Documenti che citano/);
});

test('docs: il changelog non viene proposto', () => {
  const { dir, git } = repo('dr-changelog', 'Niente qui.\n');
  writeFile(path.join(dir, 'CHANGELOG.md'), 'record-test-result.js\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'log');
  writeFile(path.join(dir, 'scripts', 'record-test-result.js'), 'y');
  git('add', '-A');
  assert.doesNotMatch(additionalContext(commit(dir).stdout), /Documenti che citano/);
});

test('docs: piani e specifiche datati e la skill graphify non vengono proposti', () => {
  const { dir, git } = repo('dr-storia', 'Niente qui.\n');
  writeFile(path.join(dir, 'docs', 'superpowers', 'plans', '2026-01-01-x.md'), 'record-test-result.js\n');
  writeFile(path.join(dir, 'docs', 'superpowers', 'specs', '2026-01-01-x.md'), 'record-test-result.js\n');
  writeFile(path.join(dir, '.claude', 'skills', 'graphify', 'references', 'query.md'), 'record-test-result.js\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'storia');
  writeFile(path.join(dir, 'scripts', 'record-test-result.js'), 'y');
  git('add', '-A');
  assert.doesNotMatch(additionalContext(commit(dir).stdout), /Documenti che citano/);
});

test('docs: a parità di file citati il documento più in superficie viene prima', () => {
  const { dir, git } = repo('dr-ordine', 'Niente qui.\n');
  writeFile(path.join(dir, 'a', 'b', 'profondo.md'), 'record-test-result.js\n');
  writeFile(path.join(dir, 'README.md'), 'record-test-result.js\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'doc');
  writeFile(path.join(dir, 'scripts', 'record-test-result.js'), 'y');
  git('add', '-A');
  const found = docsToReview(dir, ['scripts/record-test-result.js'], {});
  assert.deepStrictEqual(found.map((f) => f.doc), ['README.md', 'a/b/profondo.md']);
});

test('docs: i documenti segnalati sono al massimo cinque, i più citati per primi', () => {
  const { dir, git } = repo('dr-limite', 'Niente qui.\n');
  for (let i = 0; i < 7; i++) {
    writeFile(path.join(dir, `guida${i}.md`), 'record-test-result.js\n');
  }
  writeFile(path.join(dir, 'altra.md'), 'record-test-result.js e session-start.js\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'guide');
  writeFile(path.join(dir, 'scripts', 'record-test-result.js'), 'y');
  writeFile(path.join(dir, 'scripts', 'session-start.js'), 'y');
  git('add', '-A');
  const found = docsToReview(dir, ['scripts/record-test-result.js', 'scripts/session-start.js'], {});
  assert.strictEqual(found.length, 5);
  assert.strictEqual(found[0].doc, 'altra.md');
  assert.deepStrictEqual(found[0].files, ['record-test-result.js', 'session-start.js']);
});

test('docs: un documento troppo grande o sparito viene saltato', () => {
  const { dir, git } = repo('dr-grande', 'Niente qui.\n');
  writeFile(path.join(dir, 'enorme.md'), `${'x'.repeat(310 * 1024)} record-test-result.js\n`);
  writeFile(path.join(dir, 'sparito.md'), 'record-test-result.js\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'doc grandi');
  require('node:fs').rmSync(path.join(dir, 'sparito.md'));
  const found = docsToReview(dir, ['scripts/record-test-result.js'], {});
  assert.deepStrictEqual(found, []);
});

test('docs: fuori da un repository o senza codice nel commit non produce nulla', () => {
  const { dir } = gitRepo('dr-vuoto');
  assert.deepStrictEqual(docsToReview(dir, ['README.md'], {}), []);
  assert.deepStrictEqual(docsToReview(path.join(dir, 'non-esiste'), ['a.js'], {}), []);
});

test('docs: in un workspace il documento è cercato nel repository del sottoprogetto', () => {
  const { dir, git } = gitRepo('dr-ws');
  configure(dir);
  writeFile(path.join(dir, 'guide', 'uso.md'), 'Vedi lib-helper.ts.\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'doc');
  writeFile(path.join(dir, 'src', 'lib-helper.ts'), 'x');
  git('add', '-A');
  assert.match(additionalContext(commit(dir).stdout), /guide\/uso\.md \(cita lib-helper\.ts\)/);
});
