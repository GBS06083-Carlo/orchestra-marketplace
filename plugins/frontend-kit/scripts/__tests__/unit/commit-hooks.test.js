// Regole su commit e push (pre-commit-reminder) e promemoria di fine turno
// (stop-test-reminder). Su un repository git reale, sul branch feature/x.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const { project, writeTo, transcriptOf, edited, ran, run, assertBlocks, assertAllows, assertSilent } = require('./suite-helpers');

const PRE_COMMIT = 'pre-commit-reminder.js';
const STOP = 'stop-test-reminder.js';
const ANGULAR_JEST = { framework: { name: 'angular', version: 20 }, packageManager: 'pnpm', test: { runner: 'jest', command: 'pnpm test', threshold: 95 } };

// Repository git sul branch feature/x, con identità locale per i commit.
function gitInit(dir) {
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' });
  git('init', '-q', '-b', 'feature/x');
  git('config', 'user.email', 'kit@example.test');
  git('config', 'user.name', 'Kit');
  return dir;
}

const commit = (dir, extra = {}) => ({ tool_name: 'Bash', tool_input: { command: 'git commit -m "x"' }, cwd: dir, ...extra });
const push = (dir, command) => ({ tool_name: 'Bash', tool_input: { command }, cwd: dir });

// --- test pendenti prima del commit ----------------------------------------------

test('pre-commit: sorgente modificato con test non rilanciati blocca il commit', () => {
  const dir = gitInit(project(ANGULAR_JEST));
  assertBlocks(dir, PRE_COMMIT, commit(dir, { transcript_path: transcriptOf(dir, edited(dir, 'src/app/a.ts')) }), 'senza rilanciare i test');
});

test('pre-commit: test rilanciati dopo la modifica lasciano passare', () => {
  const dir = gitInit(project(ANGULAR_JEST));
  assertAllows(dir, PRE_COMMIT, commit(dir, { transcript_path: transcriptOf(dir, edited(dir, 'src/app/a.ts'), ran('pnpm test')) }));
});

test('pre-commit: una modifica dopo i test rende di nuovo pendente', () => {
  const dir = gitInit(project(ANGULAR_JEST));
  assertBlocks(dir, PRE_COMMIT, commit(dir, { transcript_path: transcriptOf(dir, edited(dir, 'src/app/a.ts'), ran('pnpm test'), edited(dir, 'src/app/b.ts')) }), 'senza rilanciare i test');
});

// Uno spec non è un sorgente: scriverlo non rende il commit pendente.
test('pre-commit: modificare solo uno spec non blocca', () => {
  const dir = gitInit(project(ANGULAR_JEST));
  assertAllows(dir, PRE_COMMIT, commit(dir, { transcript_path: transcriptOf(dir, edited(dir, 'src/app/a.spec.ts')) }));
});

test('pre-commit: `ng test` conta come run dei test su Angular', () => {
  const dir = gitInit(project(ANGULAR_JEST));
  assertAllows(dir, PRE_COMMIT, commit(dir, { transcript_path: transcriptOf(dir, edited(dir, 'src/app/a.ts'), ran('ng test')) }));
});

test('pre-commit: il binario del runner conta come run dei test', () => {
  const dir = gitInit(project(ANGULAR_JEST));
  assertAllows(dir, PRE_COMMIT, commit(dir, { transcript_path: transcriptOf(dir, edited(dir, 'src/app/a.ts'), ran('npx jest src/app/a.spec.ts')) }));
});

// Senza transcript l'hook non ha nulla su cui inferire: lascia passare invece di
// bloccare alla cieca.
test('pre-commit: senza transcript non blocca', () => {
  const dir = gitInit(project(ANGULAR_JEST));
  assertAllows(dir, PRE_COMMIT, commit(dir));
});

test('pre-commit: un comando che non è un commit viene ignorato', () => {
  const dir = gitInit(project(ANGULAR_JEST));
  assertAllows(dir, PRE_COMMIT, { tool_name: 'Bash', tool_input: { command: 'pnpm lint' }, cwd: dir });
});

// --- promemoria di fine turno -------------------------------------------------------

test('stop: nessun test pendente, nessun promemoria', () => {
  const dir = project(ANGULAR_JEST);
  assertSilent(dir, STOP, { transcript_path: transcriptOf(dir, edited(dir, 'src/app/a.ts'), ran('pnpm test')) });
});

test('stop: test pendenti producono il promemoria', () => {
  const dir = project(ANGULAR_JEST);
  const r = run(dir, STOP, { transcript_path: transcriptOf(dir, edited(dir, 'src/app/a.ts')) });
  assert.ok(r.stdout.includes('senza lanciare i test'), `promemoria atteso: ${r.stdout}`);
});

// --- branch protetti --------------------------------------------------------------

const PROTECTED = { ...ANGULAR_JEST, git: { protectedBranches: ['main', 'feature/x'] } };

test('pre-commit: commit su branch protetto bloccato', () => {
  const dir = gitInit(project(PROTECTED));
  assertBlocks(dir, PRE_COMMIT, commit(dir), 'branch protetto');
});

test('pre-commit: override esplicito permette il commit sul branch protetto', () => {
  const dir = gitInit(project(PROTECTED));
  assertAllows(dir, PRE_COMMIT, { tool_name: 'Bash', tool_input: { command: 'FE_KIT_ALLOW_PROTECTED_BRANCH=1 git commit -m "x"' }, cwd: dir });
});

// Per un push conta la destinazione, non il branch corrente: `git push origin
// --delete vecchio` da un branch protetto non scrive su quel branch.
[
  ['push implicito sul branch corrente', 'git push'],
  ['push esplicito sul branch protetto', 'git push origin feature/x'],
  ['push con refspec verso il branch protetto', 'git push origin HEAD:feature/x'],
  ['push -u sul branch protetto', 'git push -u origin feature/x'],
  ['cancellazione del branch protetto', 'git push origin --delete feature/x'],
  ['cancellazione con refspec vuota', 'git push origin :feature/x'],
  ['force push sul branch protetto', `git push --${['force'].join('')} origin feature/x`],
].forEach(([label, command]) => {
  test(`pre-commit: ${label} bloccato`, () => {
    const dir = gitInit(project(PROTECTED));
    assertBlocks(dir, PRE_COMMIT, push(dir, command), 'branch protetto');
  });
});

[
  ['push verso un branch non protetto', 'git push origin altro'],
  ['cancellazione di un branch non protetto', 'git push origin --delete altro'],
  ['cancellazione con refspec vuota di un branch non protetto', 'git push origin :altro'],
  ['push con refspec verso un branch non protetto', 'git push origin HEAD:altro'],
  ['push -u verso un branch non protetto', 'git push -u origin altro'],
  ['push dei soli tag', 'git push origin --tags'],
].forEach(([label, command]) => {
  test(`pre-commit: ${label} permesso`, () => {
    const dir = gitInit(project(PROTECTED));
    assertAllows(dir, PRE_COMMIT, push(dir, command));
  });
});

// Il nome del branch protetto come prefisso di un altro branch non conta.
test('pre-commit: branch con il protetto come prefisso permesso', () => {
  const dir = gitInit(project(PROTECTED));
  assertAllows(dir, PRE_COMMIT, push(dir, 'git push origin --delete feature/x-vecchio'));
});

// Un push nominato dentro un testo non è un push.
test('pre-commit: git push citato dentro un heredoc non è un push', () => {
  const dir = gitInit(project(PROTECTED));
  assertAllows(dir, PRE_COMMIT, push(dir, "cat <<'EOF'\nper pubblicare: git push origin main\nEOF"));
});

test('pre-commit: git push citato in una stringa non è un push', () => {
  const dir = gitInit(project(PROTECTED));
  assertAllows(dir, PRE_COMMIT, push(dir, 'echo "ricorda: git push origin main"'));
});

// --- politiche separate per commit e push ------------------------------------------

// `develop` chiuso ai commit diretti ma aperto al push del merge: con un elenco
// solo, toglierlo per far passare il push spegnerebbe anche il blocco sui commit.
const POLICY = { ...ANGULAR_JEST, git: { protectedBranches: { commit: ['main', 'feature/x'], push: ['main'] } } };

test('policy: commit bloccato sul branch chiuso ai soli commit', () => {
  const dir = gitInit(project(POLICY));
  assertBlocks(dir, PRE_COMMIT, commit(dir), 'branch protetto');
});

test('policy: push permesso verso lo stesso branch', () => {
  const dir = gitInit(project(POLICY));
  assertAllows(dir, PRE_COMMIT, push(dir, 'git push origin feature/x'));
});

test('policy: push implicito permesso dal branch corrente', () => {
  const dir = gitInit(project(POLICY));
  assertAllows(dir, PRE_COMMIT, push(dir, 'git push'));
});

test('policy: push bloccato verso il branch chiuso al push', () => {
  const dir = gitInit(project(POLICY));
  assertBlocks(dir, PRE_COMMIT, push(dir, 'git push origin main'), 'branch protetto');
});

// L'inverso: aperto ai commit, chiuso al push. Un branch locale di lavoro
// condiviso che non deve finire sul remoto.
const PUSH_ONLY = { ...ANGULAR_JEST, git: { protectedBranches: { commit: [], push: ['feature/x'] } } };

test('policy: commit permesso sul branch chiuso al solo push', () => {
  const dir = gitInit(project(PUSH_ONLY));
  assertAllows(dir, PRE_COMMIT, commit(dir));
});

test('policy: push bloccato verso quel branch', () => {
  const dir = gitInit(project(PUSH_ONLY));
  assertBlocks(dir, PRE_COMMIT, push(dir, 'git push origin feature/x'), 'branch protetto');
});

// La forma oggetto è una dichiarazione completa: una chiave omessa non protegge.
test('policy: chiave dichiarata applicata', () => {
  const dir = gitInit(project({ framework: { name: 'angular', version: 20 }, packageManager: 'pnpm', subprojects: ['.'], test: { runner: 'jest', command: 'pnpm test', threshold: 95 }, git: { protectedBranches: { commit: ['feature/x'] } } }, { raw: true }));
  assertBlocks(dir, PRE_COMMIT, commit(dir), 'branch protetto');
});

test('policy: chiave omessa non protegge nulla', () => {
  const dir = gitInit(project({ framework: { name: 'angular', version: 20 }, packageManager: 'pnpm', subprojects: ['.'], test: { runner: 'jest', command: 'pnpm test', threshold: 95 }, git: { protectedBranches: { commit: ['feature/x'] } } }, { raw: true }));
  assertAllows(dir, PRE_COMMIT, push(dir, 'git push origin main'));
});

void writeTo;
