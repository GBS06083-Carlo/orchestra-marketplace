// Regressioni per due falsi positivi: il promemoria pre-commit leggeva un
// `git push` dentro un heredoc quotato come comando; il guard dei segreti
// bloccava una costante il cui nome contiene "secret".
const test = require('node:test');
const { execFileSync } = require('node:child_process');
const { project, bash, assertAllows, assertBlocks } = require('./suite-helpers');

// Il branch protetto si giudica sul repository reale: serve un git su `main`.
function onMain(dir) {
  execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'main'], { stdio: 'ignore' });
  return dir;
}

const PRE_COMMIT = 'pre-commit-reminder.js';
const PROTECTED = { git: { protectedBranches: { commit: ['main'], push: ['main'] } } };

test('pre-commit: un git push dentro un heredoc quotato non è un push', () => {
  const dir = project(PROTECTED);
  assertAllows(dir, PRE_COMMIT, bash(dir, "cat <<'EOF'\nper pubblicare: git push origin main\nEOF"));
});

test('pre-commit: un git push reale dopo un heredoc resta bloccato su branch protetto', () => {
  const dir = onMain(project(PROTECTED));
  assertBlocks(dir, PRE_COMMIT, bash(dir, "cat <<'EOF'\ntesto\nEOF\ngit push origin main"), 'branch protetto');
});

const SECRET_HOOK = 'pre-secret-guard.js';
const written = (dir, content) => ({ tool_name: 'Write', tool_input: { file_path: `${dir}/src/a.ts`, content } });

test('pre-secret: una costante con "secret" nel nome e un nome di file come valore non è bloccata', () => {
  const dir = project();
  assertAllows(dir, SECRET_HOOK, written(dir, "const SECRET = 'pre-secret-guard.js';\n"));
});

test('pre-secret: una credenziale vera assegnata a una costante resta bloccata', () => {
  const dir = project();
  assertBlocks(dir, SECRET_HOOK, written(dir, "const api_key = 'Zk8fQ2mP9xLr4TnW7vB3';\n"), 'credenziale');
});
