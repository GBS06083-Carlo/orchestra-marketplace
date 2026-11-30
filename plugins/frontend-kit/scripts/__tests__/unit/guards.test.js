// Guardie che bloccano prima che un comando o un file arrivi al repository:
// pre-bash-guard (comandi), pre-secret-guard (segreti), pre-file-guard (file).
// Le stringhe con i comandi distruttivi sono composte a runtime: altrimenti il
// guard dei segreti e quello dei comandi scatterebbero su questo stesso file.
const test = require('node:test');
const path = require('node:path');
const { tmpDir } = require('./fixtures');
const { project, bash, assertBlocks, assertAllows } = require('./suite-helpers');

const BASH_GUARD = 'pre-bash-guard.js';
const SECRET_HOOK = 'pre-secret-guard.js';
const FILE_GUARD = 'pre-file-guard.js';
const FORCE = ['--force'].join('');
const HARD = ['--hard'].join('');

// --- gestore di pacchetti -----------------------------------------------------

test('pre-bash: npm install bloccato in un progetto pnpm', () => {
  const dir = project();
  assertBlocks(dir, BASH_GUARD, bash(dir, 'npm install'), 'solo pnpm');
});

test('pre-bash: yarn bloccato in un progetto pnpm', () => {
  const dir = project();
  assertBlocks(dir, BASH_GUARD, bash(dir, 'yarn add lodash'), 'solo pnpm');
});

test('pre-bash: pnpm install permesso in un progetto pnpm', () => {
  const dir = project();
  assertAllows(dir, BASH_GUARD, bash(dir, 'pnpm install'));
});

test('pre-bash: npm install --package-lock-only permesso in un progetto pnpm', () => {
  const dir = project();
  assertAllows(dir, BASH_GUARD, bash(dir, 'npm install --package-lock-only --ignore-scripts'));
});

test('pre-bash: --package-lock-only di un altro comando non sblocca npm install', () => {
  const dir = project();
  assertBlocks(dir, BASH_GUARD, bash(dir, 'npm install lodash; echo --package-lock-only'), 'solo pnpm');
});

test('pre-bash: con packageManager "node" nessun gestore è vietato', () => {
  const dir = project({ packageManager: 'node' });
  assertAllows(dir, BASH_GUARD, bash(dir, 'npm install'));
  assertAllows(dir, BASH_GUARD, bash(dir, 'pnpm install'));
});

test('pre-bash: "npm install" citato in un grep non è un comando eseguito', () => {
  const dir = project();
  assertAllows(dir, BASH_GUARD, bash(dir, 'grep "npm install" docs/README.md'));
});

test('pre-bash: commit con trailer Co-Authored-By bloccato (attribuzione AI)', () => {
  const dir = project();
  assertBlocks(dir, BASH_GUARD, bash(dir, 'git commit -m "feat: x\n\nCo-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"'), 'attribuzione AI');
});

test('pre-bash: PR con footer di Claude Code bloccata (attribuzione AI)', () => {
  const dir = project();
  assertBlocks(dir, BASH_GUARD, bash(dir, 'gh pr create --title "x" --body "corpo\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)"'), 'attribuzione AI');
});

test('pre-bash: commit senza attribuzione permesso', () => {
  const dir = project();
  assertAllows(dir, BASH_GUARD, bash(dir, 'git commit -m "fix: x"'));
});

test('pre-bash: trailer citato fuori da un commit permesso', () => {
  const dir = project();
  assertAllows(dir, BASH_GUARD, bash(dir, 'echo "Co-Authored-By: Claude <noreply@anthropic.com>"'));
});

// --- comando su un altro progetto (cd iniziale) -------------------------------

test('pre-bash: npm nel progetto raggiunto con cd, con config npm, permesso', () => {
  const npm = project({ packageManager: 'npm' }, { raw: true });
  const session = project();
  assertAllows(session, BASH_GUARD, bash(session, `cd ${npm} && npm install`));
});

test('pre-bash: pnpm nel progetto raggiunto con cd, con config npm, bloccato', () => {
  const npm = project({ packageManager: 'npm' }, { raw: true });
  const session = project();
  assertBlocks(session, BASH_GUARD, bash(session, `cd ${npm} && pnpm install`), 'solo npm');
});

test('pre-bash: npm in una cartella senza config fuori dalla sessione permesso', () => {
  const bare = tmpDir('bare');
  const session = project();
  assertAllows(session, BASH_GUARD, bash(session, `cd ${bare} && npm install`));
});

test('pre-bash: due cd diversi: resta la config della sessione (pnpm)', () => {
  const npm = project({ packageManager: 'npm' }, { raw: true });
  const session = project();
  assertBlocks(session, BASH_GUARD, bash(session, `cd ${npm} && cd ${session} && npm install`), 'solo pnpm');
});

test('pre-bash: cd nella radice della sessione la governa con la sua config', () => {
  const session = project();
  assertBlocks(session, BASH_GUARD, bash(session, `cd ${session} && npm install`), 'solo pnpm');
});

// --- comandi distruttivi -------------------------------------------------------

test('pre-bash: git push --force bloccato', () => {
  const dir = project();
  assertBlocks(dir, BASH_GUARD, bash(dir, `git push ${FORCE} origin develop`), 'distruttivo');
});

// Un `rm` ricorsivo va giudicato dal bersaglio: `/*` e `~/*` cancellano quanto
// `/`, e un `*` finale non è un confine di parola.
[
  'rm -rf /', 'rm -rf *', 'rm -rf .', 'rm -rf ~', 'rm -rf ..',
  'rm -rf /*', 'rm -rf ~/*', 'rm -rf ./*', 'rm -rf ../*', 'rm -rf /home/*',
  'rm -rf /usr', 'rm -rf ~/Documenti', 'rm -fr /etc', 'rm -Rf ~/',
  'sudo rm -rf /var', 'cd /tmp && rm -rf /', 'rm -rf dist /', 'rm -rf ~/*/node_modules',
].forEach((command) => {
  test(`pre-bash: "${command}" bloccato`, () => {
    const dir = project();
    assertBlocks(dir, BASH_GUARD, bash(dir, command), 'distruttivo');
  });
});

[
  'rm -rf node_modules', 'rm -rf dist', 'rm -rf ./build', 'rm -rf coverage .angular',
  'rm -rf /tmp/scratch-xyz', 'rm -rf ~/progetti/esempio/tmp', 'rm -f package-lock.json',
  'rm dist/main.js', 'rm -rf src/app/old-feature', 'ls -la /',
].forEach((command) => {
  test(`pre-bash: "${command}" permesso`, () => {
    const dir = project();
    assertAllows(dir, BASH_GUARD, bash(dir, command));
  });
});

// Un comando distruttivo citato in un testo non viene eseguito: l'ancora è
// l'inizio di un comando, non la presenza delle parole.
[
  ['force push citato in un echo', `echo "git push ${FORCE} origin main"`],
  ['force push dentro un heredoc quotato', `cat <<'EOF'\ngit push ${FORCE} origin main\nEOF`],
  ['reset --hard citato in un heredoc quotato', "cat <<'EOF'\nper annullare: git reset --hard\nEOF"],
  ['git clean citato in un messaggio', 'gh pr create --body "non usare git clean -fdx"'],
  ['chmod citato in un commento di documentazione', 'echo "mai chmod -R 777 ."'],
  ['force push documentato nel corpo di una PR', `gh pr create --title x --body "| git push ${FORCE} origin main | bloccato |"`],
  ['comando distruttivo citato in un messaggio di commit', `git commit -m "spiega perche git push ${FORCE} va evitato"`],
  ['comando distruttivo fra apici singoli', "echo 'git reset --hard HEAD~1'"],
].forEach(([label, command]) => {
  test(`pre-bash: ${label} permesso`, () => {
    const dir = project();
    assertAllows(dir, BASH_GUARD, bash(dir, command));
  });
});

test('pre-bash: sostituzione dentro una stringa quotata bloccata', () => {
  const dir = project();
  assertBlocks(dir, BASH_GUARD, bash(dir, `echo "esito: $(git push ${FORCE} origin main)"`), 'distruttivo');
});

// Modi in cui un comando distruttivo può nascondersi e arrivare comunque alla
// shell: ognuno deve restare bloccato.
[
  ['force push reale', `git push ${FORCE} origin main`],
  ['force push dopo un separatore', `cd /tmp; git push ${FORCE} origin main`],
  ['force push dopo un &&', `true && git push ${FORCE} origin main`],
  ['force push dopo un ||', `false || git push ${FORCE} origin main`],
  ['force push in una sottoshell', `(git push ${FORCE} origin main)`],
  ['force push in una sostituzione di comando', `echo "$(git push ${FORCE} origin main)"`],
  ['reset --hard in backtick', `echo \`git reset ${HARD}\``],
  ['force push su una riga successiva', `cd /tmp\ngit push ${FORCE} origin main`],
  ['heredoc non quotato con sostituzione', `cat <<EOF\n$(git push ${FORCE} origin main)\nEOF`],
  ['heredoc quotato passato a bash', `bash <<'EOF'\ngit push ${FORCE} origin main\nEOF`],
  ['heredoc quotato passato a zsh', "zsh <<'EOF'\nrm -rf /\nEOF"],
  ['heredoc quotato in pipe a un interprete', `cat <<'EOF' | bash\ngit push ${FORCE} origin main\nEOF`],
  ['heredoc con delimitatore mai chiuso', `cat <<'EOF'\ngit push ${FORCE} origin main`],
  ['comando dopo la chiusura di un heredoc', `cat <<'EOF'\ntesto\nEOF\ngit push ${FORCE} origin main`],
  ['comando prima dell\'apertura di un heredoc', `git push ${FORCE} origin main\ncat <<'EOF'\ntesto\nEOF`],
  ['reset --hard reale', `git reset ${HARD} HEAD~1`],
  ['git -C verso un altro repository', `git -C /altro/repo push ${FORCE} origin main`],
].forEach(([label, command]) => {
  test(`pre-bash: ${label} bloccato`, () => {
    const dir = project();
    assertBlocks(dir, BASH_GUARD, bash(dir, command), 'distruttivo');
  });
});

// --- test concorrenti e credenziali -------------------------------------------

test('pre-bash: test in background bloccato', () => {
  const dir = project();
  assertBlocks(dir, BASH_GUARD, bash(dir, 'pnpm test', { run_in_background: true }), 'concorrenti');
});

test('pre-bash: due test in catena bloccati', () => {
  const dir = project();
  assertBlocks(dir, BASH_GUARD, bash(dir, 'pnpm test && pnpm test -- auth'), 'concorrenti');
});

test('pre-bash: un solo test permesso', () => {
  const dir = project();
  assertAllows(dir, BASH_GUARD, bash(dir, 'pnpm test -- auth.service'));
});

test('pre-bash: cat di una credenziale bloccato', () => {
  const dir = project({ credentials: ['translate-api.key', '.npmrc'] });
  assertBlocks(dir, BASH_GUARD, bash(dir, 'cat scripts/translate-api.key'), 'credentials');
});

test('pre-bash: lettura di .npmrc bloccata', () => {
  const dir = project({ credentials: ['translate-api.key', '.npmrc'] });
  assertBlocks(dir, BASH_GUARD, bash(dir, 'cat .npmrc'), 'credentials');
});

// --- segreti -------------------------------------------------------------------

const privateKeyHeader = ['-----BEGIN RSA PRIVATE', 'KEY-----'].join(' ');
const jwtSample = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvZSJ9', 'dBjftJeZ4CVPmB92K27uhbUJU1p1r4wW1gFWFOEjXkY'].join('.');
const written = (dir, content) => ({ tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src', 'payload.ts'), content } });

test('pre-secret: chiave privata bloccata', () => {
  const dir = project();
  assertBlocks(dir, SECRET_HOOK, written(dir, `${privateKeyHeader}\nMIIEow==`), 'chiave privata');
});

test('pre-secret: JWT bloccato', () => {
  const dir = project();
  assertBlocks(dir, SECRET_HOOK, written(dir, `const t = '${jwtSample}';`), 'JWT');
});

test('pre-secret: mock innocuo permesso', () => {
  const dir = project();
  assertAllows(dir, SECRET_HOOK, written(dir, "const token = 'fake-token';"));
});

// --- file generati e credenziali (pre-file-guard) -----------------------------

test('pre-file: scrittura in dist bloccata', () => {
  const dir = project();
  assertBlocks(dir, FILE_GUARD, { tool_name: 'Write', tool_input: { file_path: path.join(dir, 'dist', 'main.js') } }, 'generato');
});

test('pre-file: CHANGELOG bloccato', () => {
  const dir = project();
  assertBlocks(dir, FILE_GUARD, { tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'CHANGELOG.md') } }, 'generato');
});

test('pre-file: lettura di dist permessa', () => {
  const dir = project();
  assertAllows(dir, FILE_GUARD, { tool_name: 'Read', tool_input: { file_path: path.join(dir, 'dist', 'main.js') } });
});

test('pre-file: credenziale non leggibile', () => {
  const dir = project({ credentials: ['translate-api.key', '.npmrc'] });
  assertBlocks(dir, FILE_GUARD, { tool_name: 'Read', tool_input: { file_path: path.join(dir, 'scripts', 'translate-api.key') } }, 'credenziali');
});

test('pre-file: .npmrc non leggibile', () => {
  const dir = project({ credentials: ['translate-api.key', '.npmrc'] });
  assertBlocks(dir, FILE_GUARD, { tool_name: 'Read', tool_input: { file_path: path.join(dir, '.npmrc') } }, 'credenziali');
});

// Il nome di una credenziale dentro un nome più lungo non fa di quel file una
// credenziale: la documentazione su come ruotare una chiave non è la chiave.
test('pre-file: documento che cita una credenziale nel nome è permesso', () => {
  const dir = project({ credentials: ['translate-api.key', '.npmrc'] });
  assertAllows(dir, FILE_GUARD, { tool_name: 'Read', tool_input: { file_path: path.join(dir, 'docs', 'translate-api.key-rotazione.md') } });
});
