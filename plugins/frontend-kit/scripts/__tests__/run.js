// Harness senza dipendenze: esegue ogni hook con un input JSON finto su un
// progetto temporaneo e verifica exit code e messaggio.
// Uso: node scripts/__tests__/run.js
//
// I payload che simulano un segreto sono composti a runtime, altrimenti il
// guard dei segreti impedirebbe di scrivere questo stesso file.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPTS = path.resolve(__dirname, '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-kit-'));
let failures = 0;
let passed = 0;

function writeConfig(config) {
  fs.mkdirSync(path.join(root, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'frontend-kit.json'), JSON.stringify(config, null, 2));
}

function writeFile(relative, content) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

function run(hook, input) {
  try {
    const stdout = execFileSync('node', [path.join(SCRIPTS, hook)], {
      input: JSON.stringify({ cwd: root, ...input }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
    return { code: 0, stdout, stderr: '' };
  } catch (error) {
    return { code: error.status, stdout: String(error.stdout || ''), stderr: String(error.stderr || '') };
  }
}

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    return;
  }
  failures += 1;
  process.stdout.write(`✖ ${name}\n   ${detail}\n`);
}

function blocks(name, hook, input, fragment) {
  const result = run(hook, input);
  check(name, result.code === 2 && result.stderr.includes(fragment), `atteso blocco contenente "${fragment}", ottenuto code=${result.code} stderr=${result.stderr.trim() || '(vuoto)'}`);
}

function allows(name, hook, input) {
  const result = run(hook, input);
  check(name, result.code === 0 && !result.stdout.includes('additionalContext'), `atteso nessun intervento, ottenuto code=${result.code} out=${result.stdout.trim() || '(vuoto)'} err=${result.stderr.trim()}`);
}

function warns(name, hook, input, fragment) {
  const result = run(hook, input);
  check(name, result.code === 0 && result.stdout.includes(fragment), `atteso avviso contenente "${fragment}", ottenuto code=${result.code} out=${result.stdout.trim() || '(vuoto)'}`);
}

// ---------------------------------------------------------------- angular-jest

writeConfig({
  framework: { name: 'angular', version: 20 },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95, clearCache: 'pnpm clear_jest' },
  i18n: { dir: 'src/assets/i18n', reference: 'it-IT.json' },
  styles: { varPrefix: '--ds-', requireFallback: true },
  credentials: ['translate-api.key', '.npmrc'],
});

const bash = (command, extra) => ({ tool_name: 'Bash', tool_input: { command, ...extra } });

blocks('pre-bash: npm install bloccato', 'pre-bash-guard.js', bash('npm install'), 'solo pnpm');
blocks('pre-bash: yarn bloccato', 'pre-bash-guard.js', bash('yarn add lodash'), 'solo pnpm');
allows('pre-bash: pnpm install permesso', 'pre-bash-guard.js', bash('pnpm install'));
blocks('pre-bash: git push --force bloccato', 'pre-bash-guard.js', bash('git push --force origin develop'), 'distruttivo');

// Un `rm` ricorsivo va giudicato dal bersaglio: `/*` e `~/*` cancellano quanto
// `/`, ma un `*` finale non è un confine di parola e sfuggiva al solo match
// testuale. I casi legittimi (dist, node_modules, un sottoalbero) devono passare.
[
  'rm -rf /', 'rm -rf *', 'rm -rf .', 'rm -rf ~', 'rm -rf ..',
  'rm -rf /*', 'rm -rf ~/*', 'rm -rf ./*', 'rm -rf ../*', 'rm -rf /home/*',
  'rm -rf /usr', 'rm -rf ~/Documenti', 'rm -fr /etc', 'rm -Rf ~/',
  'sudo rm -rf /var', 'cd /tmp && rm -rf /', 'rm -rf dist /', 'rm -rf ~/*/node_modules',
].forEach((command) => {
  blocks(`pre-bash: "${command}" bloccato`, 'pre-bash-guard.js', bash(command), 'distruttivo');
});

[
  'rm -rf node_modules', 'rm -rf dist', 'rm -rf ./build', 'rm -rf coverage .angular',
  'rm -rf /tmp/scratch-xyz', 'rm -rf ~/progetti/esempio/tmp', 'rm -f package-lock.json',
  'rm dist/main.js', 'rm -rf src/app/old-feature', 'ls -la /',
].forEach((command) => {
  allows(`pre-bash: "${command}" permesso`, 'pre-bash-guard.js', bash(command));
});
blocks('pre-bash: test in background bloccato', 'pre-bash-guard.js', bash('pnpm test', { run_in_background: true }), 'concorrenti');
blocks('pre-bash: due test in catena bloccati', 'pre-bash-guard.js', bash('pnpm test && pnpm test -- auth'), 'concorrenti');
allows('pre-bash: un solo test permesso', 'pre-bash-guard.js', bash('pnpm test -- auth.service'));
blocks('pre-bash: cat di una credenziale bloccato', 'pre-bash-guard.js', bash('cat scripts/translate-api.key'), 'credentials');

const edit = (file, content) => ({ tool_name: 'Write', tool_input: { file_path: writeFile(file, content), content } });
const written = (content) => ({ tool_name: 'Write', tool_input: { file_path: `${root}/src/payload.ts`, content } });

const privateKeyHeader = ['-----BEGIN RSA PRIVATE', 'KEY-----'].join(' ');
const jwtSample = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvZSJ9', 'dBjftJeZ4CVPmB92K27uhbUJU1p1r4wW1gFWFOEjXkY'].join('.');

blocks('pre-secret: chiave privata bloccata', 'pre-secret-guard.js', written(`${privateKeyHeader}\nMIIEow==`), 'chiave privata');
blocks('pre-secret: JWT bloccato', 'pre-secret-guard.js', written(`const t = '${jwtSample}';`), 'JWT');
allows('pre-secret: mock innocuo permesso', 'pre-secret-guard.js', written("const token = 'fake-token';"));

blocks('pre-file: scrittura in dist bloccata', 'pre-file-guard.js', { tool_name: 'Write', tool_input: { file_path: `${root}/dist/main.js` } }, 'generato');
blocks('pre-file: CHANGELOG bloccato', 'pre-file-guard.js', { tool_name: 'Edit', tool_input: { file_path: `${root}/CHANGELOG.md` } }, 'generato');
allows('pre-file: lettura di dist permessa', 'pre-file-guard.js', { tool_name: 'Read', tool_input: { file_path: `${root}/dist/main.js` } });
blocks('pre-file: credenziale non leggibile', 'pre-file-guard.js', { tool_name: 'Read', tool_input: { file_path: `${root}/scripts/translate-api.key` } }, 'credenziali');

warns('post-edit: ternario segnalato', 'post-edit-lint.js', edit('src/a.ts', 'const x = cond ? 1 : 2;\n'), 'ternario');
warns('post-edit: constructor injection segnalata', 'post-edit-lint.js', edit('src/b.ts', 'constructor(private svc: Service) {}\n'), 'inject()');
warns('post-edit: allowSignalWrites segnalato', 'post-edit-lint.js', edit('src/c.ts', 'effect(() => {}, { allowSignalWrites: true });\n'), 'allowSignalWrites');
warns('post-edit: isDevMode in helper segnalato', 'post-edit-lint.js', edit('src/d.ts', 'const dev = () => isDevMode();\n'), 'isDevMode()');
warns('post-edit: vi.fn in progetto Jest segnalato', 'post-edit-lint.js', edit('src/e.spec.ts', 'const spy = vi.fn();\n'), 'Vitest in un progetto Jest');
allows('post-edit: jest.fn in progetto Jest permesso', 'post-edit-lint.js', edit('src/f.spec.ts', 'const spy = jest.fn();\n'));
allows('post-edit: codice conforme permesso', 'post-edit-lint.js', edit('src/g.ts', 'const svc = inject(Service);\nif (ok) {\n  run();\n}\n'));
allows('post-edit: ternario dentro una stringa ignorato', 'post-edit-lint.js', edit('src/h.ts', "const label = 'a ? b : c';\n"));

warns('post-scss: var senza fallback segnalata', 'post-scss-lint.js', edit('src/a.scss', '.x { padding: var(--ds-spacing-large); }\n'), 'senza fallback');
warns('post-scss: hex hardcoded segnalato', 'post-scss-lint.js', edit('src/b.scss', '.x { color: #ff0000; }\n'), 'hex hardcoded');
allows('post-scss: var con fallback permessa', 'post-scss-lint.js', edit('src/c.scss', '.x { padding: var(--ds-spacing-large, 2rem); }\n'));
allows('post-scss: hex dentro una custom property permesso', 'post-scss-lint.js', edit('src/d.scss', ':root { --local-accent: #ff0000; }\n'));

writeFile('src/assets/i18n/it-IT.json', JSON.stringify({ a: { b: '1' }, c: '2' }));
warns('post-i18n: chiave mancante segnalata', 'post-i18n-parity.js', edit('src/assets/i18n/en-GB.json', JSON.stringify({ a: { b: '1' } })), 'chiavi mancanti');
fs.rmSync(path.join(root, 'src/assets/i18n/en-GB.json'));
allows('post-i18n: locale allineato permesso', 'post-i18n-parity.js', edit('src/assets/i18n/fr-FR.json', JSON.stringify({ a: { b: '1' }, c: '2' })));
warns('post-i18n: chiave in più segnalata', 'post-i18n-parity.js', edit('src/assets/i18n/de-DE.json', JSON.stringify({ a: { b: '1' }, c: '2', d: '3' })), 'in più');
fs.rmSync(path.join(root, 'src/assets/i18n/de-DE.json'));

// ------------------------------------------------------------- angular + vitest

writeConfig({
  framework: { name: 'angular', version: 22 },
  packageManager: 'pnpm',
  test: { runner: 'vitest', command: 'pnpm test', threshold: 95 },
  i18n: { dir: 'src/assets/i18n', reference: 'it-IT.json' },
  styles: { varPrefix: null, requireFallback: false },
});

warns('post-edit (vitest): jest.fn segnalato', 'post-edit-lint.js', edit('src/i.spec.ts', 'const spy = jest.fn();\n'), 'Jest in un progetto Vitest');
allows('post-edit (vitest): vi.fn permesso', 'post-edit-lint.js', edit('src/j.spec.ts', 'const spy = vi.fn();\n'));
allows('post-scss (senza design system): var senza fallback permessa', 'post-scss-lint.js', edit('src/e.scss', '.x { padding: var(--spacing-large); }\n'));
warns('post-scss (senza design system): hex comunque segnalato', 'post-scss-lint.js', edit('src/f.scss', '.x { color: #00ff00; }\n'), 'hex hardcoded');

// ------------------------------------------------------------------- react/npm

writeConfig({
  framework: { name: 'react' },
  packageManager: 'npm',
  test: { runner: 'vitest', command: 'npm test', threshold: 80 },
});

allows('pre-bash (npm): npm install permesso', 'pre-bash-guard.js', bash('npm install'));
blocks('pre-bash (npm): pnpm bloccato', 'pre-bash-guard.js', bash('pnpm install'), 'solo npm');
allows('post-edit (non-angular): constructor injection permessa', 'post-edit-lint.js', edit('src/k.ts', 'constructor(private svc: Service) {}\n'));
warns('post-edit (non-angular): ternario comunque segnalato', 'post-edit-lint.js', edit('src/l.ts', 'const x = cond ? 1 : 2;\n'), 'ternario');
// framework è atomico: senza quella clausola, merge() ricorsivo gli avrebbe
// cucito addosso la versione Angular dei default.
allows('post-edit (react): allowSignalWrites non riguarda un progetto non-Angular', 'post-edit-lint.js', edit('src/m.ts', 'effect(() => {}, { allowSignalWrites: true });\n'));

// --------------------------------------------- regole legate a una major Angular

writeConfig({
  framework: { name: 'angular', version: 18 },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95 },
});
allows('post-edit (ng18): allowSignalWrites permesso, rimosso solo dalla 19', 'post-edit-lint.js', edit('src/n.ts', 'effect(() => {}, { allowSignalWrites: true });\n'));
warns('post-edit (ng18): inject() resta richiesto', 'post-edit-lint.js', edit('src/o.ts', 'constructor(private svc: Service) {}\n'), 'inject()');

writeConfig({
  framework: { name: 'angular', version: 19 },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95 },
});
warns('post-edit (ng19): allowSignalWrites segnalato', 'post-edit-lint.js', edit('src/p.ts', 'effect(() => {}, { allowSignalWrites: true });\n'), 'allowSignalWrites');

writeConfig({
  framework: { name: 'angular', version: null },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95 },
});
warns('post-edit (versione non dichiarata): regole versionate tutte attive', 'post-edit-lint.js', edit('src/q.ts', 'effect(() => {}, { allowSignalWrites: true });\n'), 'allowSignalWrites');

// ------------------------------------------------------- riferimento i18n

// Il locale sorgente non ha un default sensato: dipende dalla lingua in cui il
// team scrive le chiavi. Senza, o con un nome sbagliato, l'hook deve dirlo —
// tacere spegnerebbe il controllo i18n senza che nulla lo segnali.
writeConfig({
  framework: { name: 'angular', version: 20 },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95 },
  i18n: { dir: 'src/assets/i18n', reference: null },
});
warns('i18n: riferimento non dichiarato viene segnalato', 'post-i18n-parity.js', edit('src/assets/i18n/nb-NO.json', JSON.stringify({ a: '1' })), 'non è dichiarato');

writeConfig({
  framework: { name: 'angular', version: 20 },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95 },
  i18n: { dir: 'src/assets/i18n', reference: 'sv-SE.json' },
});
warns('i18n: riferimento inesistente viene segnalato', 'post-i18n-parity.js', edit('src/assets/i18n/nn-NO.json', JSON.stringify({ a: '1' })), 'non esiste');

// ------------------------------------------------- compatibilità con `preset`

// Una config scritta prima che framework e runner fossero separati deve
// comportarsi esattamente come la sua traduzione, senza riscrivere il file.
writeConfig({
  preset: 'angular-vitest',
  packageManager: 'pnpm',
  test: { command: 'pnpm test', threshold: 95 },
});
warns('legacy angular-vitest: runner dedotto dal preset', 'post-edit-lint.js', edit('src/r.spec.ts', 'const spy = jest.fn();\n'), 'Jest in un progetto Vitest');
warns('legacy angular-vitest: framework dedotto dal preset', 'post-edit-lint.js', edit('src/s.ts', 'constructor(private svc: Service) {}\n'), 'inject()');

writeConfig({
  preset: 'react-vitest',
  packageManager: 'pnpm',
  test: { command: 'pnpm test', threshold: 95 },
});
allows('legacy react-vitest: regole Angular spente', 'post-edit-lint.js', edit('src/t.ts', 'constructor(private svc: Service) {}\n'));

// Con entrambi gli schemi presenti vince quello nuovo, altrimenti una config
// a metà migrazione si comporterebbe in modo imprevedibile.
writeConfig({
  framework: { name: 'angular', version: 20 },
  framework: { name: 'react' },
  packageManager: 'pnpm',
  test: { runner: 'vitest', command: 'pnpm test', threshold: 95 },
});
allows('legacy: framework esplicito prevale sul preset', 'post-edit-lint.js', edit('src/u.ts', 'constructor(private svc: Service) {}\n'));

// La traduzione è una funzione pura: la verifico anche direttamente.
const { normalize } = require('../lib');
[
  ['angular-jest', 'angular', 'jest'],
  ['angular-vitest', 'angular', 'vitest'],
  ['react-vitest', 'react', 'vitest'],
].forEach(([preset, name, runner]) => {
  const out = normalize({ preset });
  check(
    `normalize("${preset}") → ${name} + ${runner}`,
    out.framework.name === name && out.test.runner === runner && out.preset === undefined,
    `ottenuto ${JSON.stringify(out)}`,
  );
});
check(
  'normalize: version diventa intero',
  normalize({ framework: { name: 'angular', version: '20' } }).framework.version === 20,
  'la major deve essere numerica anche se scritta come stringa',
);
check(
  'normalize: version assente resta null',
  normalize({ framework: { name: 'angular' } }).framework.version === null,
  'una versione non dichiarata non va inventata',
);

// ------------------------------------------------------------------ senza config

fs.rmSync(path.join(root, '.claude', 'frontend-kit.json'));
allows('default: pnpm permesso senza config', 'pre-bash-guard.js', bash('pnpm install'));
blocks('default: npm bloccato senza config', 'pre-bash-guard.js', bash('npm install'), 'solo pnpm');

// ------------------------------------------------------------------- toolchain

const toolchain = require('../toolchain');

// Confronto di versione: è ciò che decide se proporre un aggiornamento.
[
  ['0.9.72', '0.9.97', true],
  ['0.9.97', '0.9.97', false],
  ['1.0.0', '0.9.99', false],
  ['0.9.9', '0.9.10', true],   // confronto numerico, non lessicografico
  ['1.2', '1.2.1', true],
  [null, '1.0.0', null],
  ['1.0.0', null, null],
].forEach(([current, latest, expected]) => {
  check(
    `toolchain: isOutdated(${current}, ${latest}) === ${expected}`,
    toolchain.isOutdated(current, latest) === expected,
    `ottenuto ${toolchain.isOutdated(current, latest)}`,
  );
});

// La diagnosi locale non deve toccare la rete né lanciare eccezioni, e ogni
// riga deve portare un comando risolutivo quando c'è qualcosa da fare.
const diagnosis = toolchain.diagnose(false);
check('toolchain: diagnose() produce righe', diagnosis.length >= 4, `ottenute ${diagnosis.length}`);
check(
  'toolchain: ogni riga ha livello e descrizione',
  diagnosis.every((row) => row.level && row.what && row.detail !== undefined),
  'riga incompleta',
);
check(
  'toolchain: le righe ok non propongono comandi',
  diagnosis.filter((row) => row.level === 'ok').every((row) => row.fix === null),
  'una riga ok propone un comando',
);
check(
  'toolchain: le righe da sistemare portano un comando',
  diagnosis.filter((row) => row.level === 'missing' || row.level === 'outdated').every((row) => typeof row.fix === 'string' && row.fix.length > 0),
  'una riga da sistemare non propone nulla',
);
check(
  'toolchain: actionable() filtra le sole righe con comando',
  toolchain.actionable(diagnosis).every((row) => row.fix),
  'actionable ha restituito una riga senza comando',
);

// Il kit dichiara i due MCP nel manifest: se il file sparisce, Figma e Jira
// smettono silenziosamente di essere forniti.
const manifest = JSON.parse(fs.readFileSync(path.join(SCRIPTS, '..', '.claude-plugin', 'plugin.json'), 'utf8'));
check('manifest: dichiara mcpServers', manifest.mcpServers === './.mcp.json', `ottenuto ${manifest.mcpServers}`);
const mcp = JSON.parse(fs.readFileSync(path.join(SCRIPTS, '..', '.mcp.json'), 'utf8'));
check('mcp: figma e atlassian presenti', Boolean(mcp.mcpServers.figma && mcp.mcpServers.atlassian), `ottenuti ${Object.keys(mcp.mcpServers).join(', ')}`);

fs.rmSync(root, { recursive: true, force: true });

process.stdout.write(`\n${passed} verifiche superate, ${failures} fallite\n`);
process.exit(failures > 0 ? 1 : 0);
