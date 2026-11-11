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

// Una config completa: tutte le chiavi richieste dichiarate, come le lascia
// fe-kit-init dopo le domande. I test sovrascrivono solo ciò che verificano.
// Le config parziali servono a testare il comportamento con chiavi mancanti,
// e si scrivono con `{ raw: true }`.
const COMPLETE = {
  framework: { name: 'angular', version: null },
  packageManager: 'pnpm',
  subprojects: ['.'],
  test: { runner: 'jest', command: 'pnpm test' },
  lint: 'pnpm lint',
  build: 'pnpm build',
  i18n: { dir: null, reference: null },
  styles: { varPrefix: null, requireFallback: true, designSystem: null },
  docs: { jsdoc: true, generate: null, dir: null },
  git: { forge: null, protectedBranches: { commit: ['main', 'master'], push: ['main', 'master'] } },
  graphify: { keepVersions: 3, logLines: 2000 },
  generated: ['dist', 'node_modules'],
  credentials: [],
};

function deepMerge(base, override) {
  const out = { ...base };
  Object.keys(override).forEach((key) => {
    const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
    out[key] = isObject(base[key]) && isObject(override[key]) ? deepMerge(base[key], override[key]) : override[key];
  });
  return out;
}

function writeConfig(config, { raw = false } = {}) {
  const final = raw ? config : deepMerge(COMPLETE, config);
  fs.mkdirSync(path.join(root, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'frontend-kit.json'), JSON.stringify(final, null, 2));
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

// `allows` accetta qualunque output che non sia un additionalContext, quindi non
// distingue il silenzio dal systemMessage di stop-test-reminder: per quell'hook
// serve verificare che non abbia scritto proprio nulla.
function silent(name, hook, input) {
  const result = run(hook, input);
  check(name, result.code === 0 && result.stdout.trim() === '', `atteso nessun output, ottenuto code=${result.code} out=${result.stdout.trim()}`);
}

let transcriptSeq = 0;

// Transcript di sessione finto: la sequenza di tool_use da cui `pendingTests`
// ricostruisce quali sottoprogetti hanno sorgenti modificati e test non rilanciati.
function transcript(...calls) {
  transcriptSeq += 1;
  const file = path.join(root, `.transcript-${transcriptSeq}.jsonl`);
  const lines = calls.map((call) => JSON.stringify({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: call.name, input: call.input }] },
  }));
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  return file;
}

const edited = (relative) => ({ name: 'Edit', input: { file_path: path.join(root, relative) } });
const ran = (command) => ({ name: 'Bash', input: { command } });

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
// Un nome di manager citato in un grep non è un comando eseguito.
allows('pre-bash: "npm install" citato in un grep permesso', 'pre-bash-guard.js', bash('grep "npm install" docs/README.md'));
// Attribuzione AI: il progetto la vieta (git.noAiAttribution, attivo di default).
blocks('pre-bash: trailer Co-Authored-By in un commit bloccato', 'pre-bash-guard.js', bash('git commit -m "feat: x\n\nCo-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"'), 'attribuzione AI');
blocks('pre-bash: footer Claude Code in una PR bloccato', 'pre-bash-guard.js', bash('gh pr create --title "x" --body "corpo\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)"'), 'attribuzione AI');
allows('pre-bash: commit senza attribuzione permesso', 'pre-bash-guard.js', bash('git commit -m "fix: x"'));
allows('pre-bash: trailer citato fuori da un commit permesso', 'pre-bash-guard.js', bash('echo "Co-Authored-By: Claude <noreply@anthropic.com>"'));

// Il comando si giudica sul progetto a cui si riferisce, non su quello della
// sessione: un `cd` iniziale verso un progetto con la sua config, o una cartella
// senza config fuori dalla sessione (che sta per diventare un progetto).
const extraDirs = [];
function projectAt(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-kit-proj-'));
  extraDirs.push(dir);
  if (config) {
    fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'frontend-kit.json'), JSON.stringify(config));
  }
  return dir;
}
const npmProject = projectAt({ packageManager: 'npm' });
const bareFolder = projectAt(null);
allows('pre-bash: npm nel progetto cd con config npm permesso', 'pre-bash-guard.js', bash(`cd ${npmProject} && npm install`));
blocks('pre-bash: pnpm nel progetto cd con config npm bloccato', 'pre-bash-guard.js', bash(`cd ${npmProject} && pnpm install`), 'solo npm');
allows('pre-bash: npm in una cartella senza config fuori dalla sessione permesso', 'pre-bash-guard.js', bash(`cd ${bareFolder} && npm install`));
blocks('pre-bash: due cd: resta la config della sessione (pnpm)', 'pre-bash-guard.js', bash(`cd ${npmProject} && cd ${root} && npm install`), 'solo pnpm');
blocks('pre-bash: cd nella radice della sessione governata dalla sua config', 'pre-bash-guard.js', bash(`cd ${root} && npm install`), 'solo pnpm');
for (const dir of extraDirs) {
  fs.rmSync(dir, { recursive: true, force: true });
}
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
// Un comando distruttivo citato in un testo non è un comando distruttivo: un
// heredoc quotato è letterale per definizione, e il corpo di un `echo` non
// viene eseguito. Il messaggio di una PR che documenta un force push ne è il
// caso reale — e un blocco che scatta su cosa stai scrivendo, invece che su
// cosa stai eseguendo, è un blocco che verrà disattivato.
// I comandi veri restano bloccati: l'ancora è l'inizio di un comando, non la
// presenza delle parole.
const FORCE = ['--force'].join('');
[
  ['force push citato in un echo', `echo "git push ${FORCE} origin main"`],
  ['force push dentro un heredoc quotato', `cat <<'EOF'\ngit push ${FORCE} origin main\nEOF`],
  ['reset --hard citato in un heredoc quotato', "cat <<'EOF'\nper annullare: git reset --hard\nEOF"],
  ['git clean citato in un messaggio', 'gh pr create --body "non usare git clean -fdx"'],
  ['chmod citato in un commento di documentazione', `echo "mai chmod -R 777 ."`],
  // Il caso reale: il corpo di una PR che documenta un comando distruttivo.
  ['force push documentato nel corpo di una PR', `gh pr create --title x --body "| git push ${FORCE} origin main | bloccato |"`],
  ['comando distruttivo citato in un messaggio di commit', `git commit -m "spiega perche git push ${FORCE} va evitato"`],
  ['comando distruttivo fra apici singoli', `echo 'git reset --hard HEAD~1'`],
].forEach(([label, command]) => {
  allows(`pre-bash: ${label} permesso`, 'pre-bash-guard.js', bash(command));
});

// Una sostituzione dentro i doppi apici viene eseguita: svuotare l'intera
// stringa aprirebbe un buco esattamente lì.
blocks(
  'pre-bash: sostituzione dentro una stringa quotata bloccata',
  'pre-bash-guard.js',
  bash(`echo "esito: $(git push ${FORCE} origin main)"`),
  'distruttivo',
);

// Il testo è innocuo solo finché resta testo. Questi sono i modi in cui un
// comando distruttivo può nascondersi e arrivare comunque alla shell: ognuno
// deve restare bloccato, o la guardia è stata indebolita invece che corretta.
const HARD = ['--hard'].join('');
[
  ['force push reale', `git push ${FORCE} origin main`],
  ['force push dopo un separatore', `cd /tmp; git push ${FORCE} origin main`],
  ['force push dopo un &&', `true && git push ${FORCE} origin main`],
  ['force push dopo un ||', `false || git push ${FORCE} origin main`],
  ['force push in una sottoshell', `(git push ${FORCE} origin main)`],
  ['force push in una sostituzione di comando', `echo "$(git push ${FORCE} origin main)"`],
  ['reset --hard in backtick', `echo \`git reset ${HARD}\``],
  ['force push su una riga successiva', `cd /tmp\ngit push ${FORCE} origin main`],
  // Un heredoc nudo espande `$(...)`: il corpo non è letterale.
  ['heredoc non quotato con sostituzione', `cat <<EOF\n$(git push ${FORCE} origin main)\nEOF`],
  // Passato a un interprete, il corpo È lo script che verrà eseguito.
  ['heredoc quotato passato a bash', `bash <<'EOF'\ngit push ${FORCE} origin main\nEOF`],
  ['heredoc quotato passato a zsh', "zsh <<'EOF'\nrm -rf /\nEOF"],
  ['heredoc quotato in pipe a un interprete', `cat <<'EOF' | bash\ngit push ${FORCE} origin main\nEOF`],
  ['heredoc con delimitatore mai chiuso', `cat <<'EOF'\ngit push ${FORCE} origin main`],
  ['comando dopo la chiusura di un heredoc', `cat <<'EOF'\ntesto\nEOF\ngit push ${FORCE} origin main`],
  ['comando prima dell\'apertura di un heredoc', `git push ${FORCE} origin main\ncat <<'EOF'\ntesto\nEOF`],
  ['reset --hard reale', `git reset ${HARD} HEAD~1`],
  ['git -C verso un altro repository', `git -C /altro/repo push ${FORCE} origin main`],
].forEach(([label, command]) => {
  blocks(`pre-bash: ${label} bloccato`, 'pre-bash-guard.js', bash(command), 'distruttivo');
});

blocks('pre-bash: test in background bloccato', 'pre-bash-guard.js', bash('pnpm test', { run_in_background: true }), 'concorrenti');
blocks('pre-bash: due test in catena bloccati', 'pre-bash-guard.js', bash('pnpm test && pnpm test -- auth'), 'concorrenti');
allows('pre-bash: un solo test permesso', 'pre-bash-guard.js', bash('pnpm test -- auth.service'));
blocks('pre-bash: cat di una credenziale bloccato', 'pre-bash-guard.js', bash('cat scripts/translate-api.key'), 'credentials');

blocks('pre-bash: lettura di .npmrc bloccata', 'pre-bash-guard.js', bash('cat .npmrc'), 'credentials');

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
blocks('pre-file: .npmrc non leggibile', 'pre-file-guard.js', { tool_name: 'Read', tool_input: { file_path: `${root}/.npmrc` } }, 'credenziali');
// Il nome di una credenziale dentro un nome di file più lungo non fa di quel
// file una credenziale: la documentazione su come ruotare una chiave non è la
// chiave. Una guardia che blocca i documenti è una guardia che verrà disattivata.
allows('pre-file: documento che cita una credenziale nel nome permesso', 'pre-file-guard.js', { tool_name: 'Read', tool_input: { file_path: `${root}/docs/translate-api.key-rotazione.md` } });

warns('post-edit: ternario segnalato', 'post-edit-lint.js', edit('src/a.ts', 'const x = cond ? 1 : 2;\n'), 'ternario');
warns('post-edit: constructor injection segnalata', 'post-edit-lint.js', edit('src/b.ts', 'constructor(private svc: Service) {}\n'), 'inject()');
warns('post-edit: allowSignalWrites segnalato', 'post-edit-lint.js', edit('src/c.ts', 'effect(() => {}, { allowSignalWrites: true });\n'), 'allowSignalWrites');
warns('post-edit: isDevMode in helper segnalato', 'post-edit-lint.js', edit('src/d.ts', 'const dev = () => isDevMode();\n'), 'isDevMode()');
warns('post-edit: vi.fn in progetto Jest segnalato', 'post-edit-lint.js', edit('src/e.spec.ts', 'const spy = vi.fn();\n'), 'Vitest in un progetto Jest');
allows('post-edit: jest.fn in progetto Jest permesso', 'post-edit-lint.js', edit('src/f.spec.ts', 'const spy = jest.fn();\n'));
allows('post-edit: codice conforme permesso', 'post-edit-lint.js', edit('src/g.ts', 'const svc = inject(Service);\nif (ok) {\n  run();\n}\n'));
allows('post-edit: ternario dentro una stringa ignorato', 'post-edit-lint.js', edit('src/h.ts', "const label = 'a ? b : c';\n"));

// Un conditional type usa `?` e `:` con la stessa forma di un ternario, ma è
// l'unico modo di esprimere quel tipo: vietarlo significherebbe vietare
// TypeScript. La regola riguarda le espressioni, non le posizioni di tipo.
allows('post-edit: conditional type non è un ternario', 'post-edit-lint.js', edit('src/h2.ts', 'type Unwrap<T> = T extends Promise<infer U> ? U : T;\n'));
allows('post-edit: conditional type in una interface', 'post-edit-lint.js', edit('src/h3.ts', 'interface Box<T> {\n  value: T extends string ? string : number;\n}\n'));
allows('post-edit: conditional type in un type esteso su più righe', 'post-edit-lint.js', edit('src/h4.ts', 'type Id<T> =\n  T extends { id: infer I } ? I : never;\n'));
warns('post-edit: ternario in una riga che dichiara un tipo resta segnalato', 'post-edit-lint.js', edit('src/h5.ts', 'const x: string = cond ? a : b;\n'), 'ternario');

warns('post-scss: var senza fallback segnalata', 'post-scss-lint.js', edit('src/a.scss', '.x { padding: var(--ds-spacing-large); }\n'), 'senza fallback');
warns('post-scss: hex hardcoded segnalato', 'post-scss-lint.js', edit('src/b.scss', '.x { color: #ff0000; }\n'), 'hex hardcoded');
allows('post-scss: var con fallback permessa', 'post-scss-lint.js', edit('src/c.scss', '.x { padding: var(--ds-spacing-large, 2rem); }\n'));
allows('post-scss: hex dentro una custom property permesso', 'post-scss-lint.js', edit('src/d.scss', ':root { --local-accent: #ff0000; }\n'));

const PRESETS = path.resolve(SCRIPTS, '..', 'presets', 'design-system');
const dls = JSON.parse(fs.readFileSync(path.join(PRESETS, 'dls.json'), 'utf8'));
const dsUnico = JSON.parse(fs.readFileSync(path.join(PRESETS, 'ds-unico.json'), 'utf8'));

check('preset dls: pacchetto e prefisso corretti', dls.package === '@fabrick/orc-dls-library' && dls.styles.varPrefix === '--fbk-gbs-dls-' && dls.htmlRootClass === 'fbk-gbs-dls', `ottenuto ${JSON.stringify(dls)}`);
check('preset ds-unico: pacchetto corretto e nessun prefisso', dsUnico.package === '@fabrick/component-library' && dsUnico.styles.varPrefix === null && dsUnico.styles.globalStyles.length === 4, `ottenuto ${JSON.stringify(dsUnico)}`);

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

// --------------------------------------------------------------- design system

writeConfig({
  framework: { name: 'angular', version: 20 },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95 },
  i18n: { dir: 'src/assets/i18n', reference: 'it-IT.json' },
  styles: { varPrefix: '--fbk-gbs-dls-', requireFallback: true, designSystem: 'dls' },
});

warns('post-scss (dls): var senza fallback segnalata con il prefisso fisso', 'post-scss-lint.js', edit('src/dls-a.scss', '.x { padding: var(--fbk-gbs-dls-spacing-large); }\n'), 'senza fallback');
warns('post-scss (dls): hex hardcoded segnalato con il prefisso fisso', 'post-scss-lint.js', edit('src/dls-b.scss', '.x { color: #112233; }\n'), 'var(--fbk-gbs-dls-*)');
warns('post-scss (dls): il token suggerito nel messaggio esiste davvero', 'post-scss-lint.js', edit('src/dls-c.scss', '.x { padding: var(--fbk-gbs-dls-spacing-large); }\n'), 'var(--fbk-gbs-dls-spacing-large, 2rem)');

writeConfig({
  framework: { name: 'angular', version: 20 },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95 },
  i18n: { dir: 'src/assets/i18n', reference: 'it-IT.json' },
  styles: { varPrefix: null, requireFallback: false, designSystem: 'ds-unico' },
});

allows('post-scss (ds-unico): var senza fallback permessa, nessun prefisso fisso', 'post-scss-lint.js', edit('src/dsu-a.scss', '.x { padding: var(--color-absolute-white); }\n'));
warns('post-scss (ds-unico): hex hardcoded comunque segnalato', 'post-scss-lint.js', edit('src/dsu-b.scss', '.x { color: #112233; }\n'), 'token del design system');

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

// ---------------------------------------------- test pendenti e pre-commit

// `pendingTests` ricostruisce dal transcript quali sottoprogetti hanno sorgenti
// modificati e test non rilanciati dopo l'ultima modifica. È l'unica inferenza
// del kit che produce un blocco, quindi va verificata nei due sensi: un falso
// positivo blocca un commit legittimo, un falso negativo lascia passare codice
// non testato.
writeConfig({
  framework: { name: 'angular', version: 20 },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95 },
});

execFileSync('git', ['-C', root, 'init', '-q', '-b', 'feature/x']);
execFileSync('git', ['-C', root, 'config', 'user.email', 'kit@example.test']);
execFileSync('git', ['-C', root, 'config', 'user.name', 'Kit']);

const commit = (extra) => ({ tool_name: 'Bash', tool_input: { command: 'git commit -m "x"' }, cwd: root, ...extra });

blocks(
  'pre-commit: sorgente modificato e test non rilanciati blocca il commit',
  'pre-commit-reminder.js',
  commit({ transcript_path: transcript(edited('src/app/a.ts')) }),
  'senza rilanciare i test',
);
allows(
  'pre-commit: test rilanciati dopo la modifica lasciano passare',
  'pre-commit-reminder.js',
  commit({ transcript_path: transcript(edited('src/app/a.ts'), ran('pnpm test')) }),
);
blocks(
  'pre-commit: una modifica dopo i test rende di nuovo pendente',
  'pre-commit-reminder.js',
  commit({ transcript_path: transcript(edited('src/app/a.ts'), ran('pnpm test'), edited('src/app/b.ts')) }),
  'senza rilanciare i test',
);
// Uno spec non è un sorgente: scriverlo non rende il commit pendente, altrimenti
// ogni sessione di soli test finirebbe bloccata.
allows(
  'pre-commit: modificare solo uno spec non blocca',
  'pre-commit-reminder.js',
  commit({ transcript_path: transcript(edited('src/app/a.spec.ts')) }),
);
allows(
  'pre-commit: `ng test` conta come run dei test su Angular',
  'pre-commit-reminder.js',
  commit({ transcript_path: transcript(edited('src/app/a.ts'), ran('ng test')) }),
);
allows(
  'pre-commit: il binario del runner conta come run dei test',
  'pre-commit-reminder.js',
  commit({ transcript_path: transcript(edited('src/app/a.ts'), ran('npx jest src/app/a.spec.ts')) }),
);
// Un comando non è il transcript di una sessione: senza, l'hook non ha nulla su
// cui inferire e deve lasciar passare invece di bloccare alla cieca.
allows('pre-commit: senza transcript non blocca', 'pre-commit-reminder.js', commit({}));
allows('pre-commit: comando che non è un commit viene ignorato', 'pre-commit-reminder.js', { tool_name: 'Bash', tool_input: { command: 'pnpm lint' }, cwd: root });

silent('stop: nessun test pendente, nessun promemoria', 'stop-test-reminder.js', { transcript_path: transcript(edited('src/app/a.ts'), ran('pnpm test')) });
check(
  'stop: test pendenti producono il promemoria',
  run('stop-test-reminder.js', { transcript_path: transcript(edited('src/app/a.ts')) }).stdout.includes('senza lanciare i test'),
  'atteso un systemMessage di promemoria',
);

// Branch protetto: il blocco vale per commit e push, e l'override esplicito
// deve restare l'unica via d'uscita.
writeConfig({
  framework: { name: 'angular', version: 20 },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95 },
  git: { protectedBranches: ['main', 'feature/x'] },
});
blocks('pre-commit: commit su branch protetto bloccato', 'pre-commit-reminder.js', commit({}), 'branch protetto');
allows(
  'pre-commit: override esplicito permette il commit sul branch protetto',
  'pre-commit-reminder.js',
  { tool_name: 'Bash', tool_input: { command: 'FE_KIT_ALLOW_PROTECTED_BRANCH=1 git commit -m "x"' }, cwd: root },
);

// Per un push il branch che conta è la destinazione, non quello su cui ci si
// trova: `git push origin --delete vecchio` da main non scrive su main. Guardare
// il branch corrente bloccava la manutenzione ordinaria dei branch remoti, e un
// blocco che scatta a vuoto è un blocco che verrà disattivato.
const push = (command) => ({ tool_name: 'Bash', tool_input: { command }, cwd: root });

[
  ['push implicito sul branch corrente', 'git push'],
  ['push esplicito sul branch protetto', 'git push origin feature/x'],
  ['push con refspec verso il branch protetto', 'git push origin HEAD:feature/x'],
  ['push -u sul branch protetto', 'git push -u origin feature/x'],
  ['cancellazione del branch protetto', 'git push origin --delete feature/x'],
  ['cancellazione con refspec vuota', 'git push origin :feature/x'],
  ['force push sul branch protetto', 'git push --force origin feature/x'],
].forEach(([label, command]) => {
  blocks(`pre-commit: ${label} bloccato`, 'pre-commit-reminder.js', push(command), 'branch protetto');
});

[
  ['push verso un branch non protetto', 'git push origin altro'],
  ['cancellazione di un branch non protetto', 'git push origin --delete altro'],
  ['cancellazione con refspec vuota di un branch non protetto', 'git push origin :altro'],
  ['push con refspec verso un branch non protetto', 'git push origin HEAD:altro'],
  ['push -u verso un branch non protetto', 'git push -u origin altro'],
  ['push dei soli tag', 'git push origin --tags'],
].forEach(([label, command]) => {
  allows(`pre-commit: ${label} permesso`, 'pre-commit-reminder.js', push(command));
});

// Il nome del branch protetto può comparire come prefisso di un altro branch:
// `feature/x-vecchio` non è `feature/x`.
allows('pre-commit: branch con il protetto come prefisso permesso', 'pre-commit-reminder.js', push('git push origin --delete feature/x-vecchio'));

// Un comando che nomina `git push` dentro un testo — un heredoc, un messaggio,
// una stringa di documentazione — non è un push.
allows(
  'pre-commit: git push citato dentro un heredoc non è un push',
  'pre-commit-reminder.js',
  push("cat <<'EOF'\nper pubblicare: git push origin main\nEOF"),
);
allows(
  'pre-commit: git push citato in una stringa non è un push',
  'pre-commit-reminder.js',
  push('echo "ricorda: git push origin main"'),
);

// Politiche distinte per commit e push. Il caso reale: `develop` chiuso ai
// commit diretti ma aperto al push del merge — con un elenco solo, toglierlo
// per far passare il push spegnerebbe anche il blocco sui commit.
writeConfig({
  framework: { name: 'angular', version: 20 },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95 },
  git: { protectedBranches: { commit: ['main', 'feature/x'], push: ['main'] } },
});
blocks('policy: commit bloccato sul branch chiuso ai soli commit', 'pre-commit-reminder.js', commit({}), 'branch protetto');
allows('policy: push permesso verso lo stesso branch', 'pre-commit-reminder.js', push('git push origin feature/x'));
allows('policy: push implicito permesso dal branch corrente', 'pre-commit-reminder.js', push('git push'));
blocks('policy: push bloccato verso il branch chiuso al push', 'pre-commit-reminder.js', push('git push origin main'), 'branch protetto');

// L'inverso: aperto ai commit, chiuso al push. Un branch locale di lavoro
// condiviso che non deve finire sul remoto.
writeConfig({
  framework: { name: 'angular', version: 20 },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95 },
  git: { protectedBranches: { commit: [], push: ['feature/x'] } },
});
allows('policy: commit permesso sul branch chiuso al solo push', 'pre-commit-reminder.js', commit({}));
blocks('policy: push bloccato verso quel branch', 'pre-commit-reminder.js', push('git push origin feature/x'), 'branch protetto');

// La forma oggetto è una dichiarazione completa: una chiave omessa non eredita
// i default, altrimenti `{ "commit": [...] }` proteggerebbe di nascosto anche
// branch che l'utente non ha nominato.
writeConfig({
  framework: { name: 'angular', version: 20 },
  packageManager: 'pnpm',
  test: { runner: 'jest', command: 'pnpm test', threshold: 95 },
  subprojects: ['.'],
  git: { protectedBranches: { commit: ['feature/x'] } },
}, { raw: true });
blocks('policy: chiave dichiarata applicata', 'pre-commit-reminder.js', commit({}), 'branch protetto');
allows('policy: chiave omessa non protegge nulla', 'pre-commit-reminder.js', push('git push origin main'));

fs.rmSync(path.join(root, '.git'), { recursive: true, force: true });

// La normalizzazione a monte: l'array vale per entrambe le azioni, l'oggetto
// parziale completa con elenchi vuoti, il valore assurdo non protegge nulla
// invece di far esplodere l'hook.
const { branchPolicy, config, KIT_FIXED } = require('../lib');
[
  ['array: vale per commit e push', ['main'], { commit: ['main'], push: ['main'] }],
  ['oggetto completo', { commit: ['a'], push: ['b'] }, { commit: ['a'], push: ['b'] }],
  ['oggetto parziale', { commit: ['a'] }, { commit: ['a'], push: [] }],
  ['oggetto vuoto', {}, { commit: [], push: [] }],
  ['stringa', 'main', { commit: [], push: [] }],
  ['null', null, { commit: [], push: [] }],
].forEach(([label, input, expected]) => {
  check(
    `branchPolicy: ${label}`,
    JSON.stringify(branchPolicy(input)) === JSON.stringify(expected),
    `ottenuto ${JSON.stringify(branchPolicy(input))}`,
  );
});

check(
  'nessun default: senza protectedBranches dichiarati nessun branch è protetto',
  branchPolicy(config(os.tmpdir()).git?.protectedBranches).commit.length === 0,
  `ottenuto ${JSON.stringify(branchPolicy(config(os.tmpdir()).git?.protectedBranches))}`,
);
check(
  'valori fissati dal kit: soglia 95 e attribuzione AI vietata',
  KIT_FIXED.test.threshold === 95 && KIT_FIXED.git.noAiAttribution === true,
  `ottenuto ${JSON.stringify(KIT_FIXED)}`,
);
// ------------------------------------------------- compatibilità con `preset`

// Una config scritta prima che framework e runner fossero separati deve
// comportarsi esattamente come la sua traduzione, senza riscrivere il file.
writeConfig({
  preset: 'angular-vitest',
  packageManager: 'pnpm',
  test: { command: 'pnpm test', threshold: 95 },
}, { raw: true });
warns('legacy angular-vitest: runner dedotto dal preset', 'post-edit-lint.js', edit('src/r.spec.ts', 'const spy = jest.fn();\n'), 'Jest in un progetto Vitest');
warns('legacy angular-vitest: framework dedotto dal preset', 'post-edit-lint.js', edit('src/s.ts', 'constructor(private svc: Service) {}\n'), 'inject()');

writeConfig({
  preset: 'react-vitest',
  packageManager: 'pnpm',
  test: { command: 'pnpm test', threshold: 95 },
}, { raw: true });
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
allows('senza config: il kit è spento, npm permesso', 'pre-bash-guard.js', bash('npm install'));
allows('senza config: il kit è spento, pnpm permesso', 'pre-bash-guard.js', bash('pnpm install'));
blocks('senza config: il comando distruttivo resta bloccato', 'pre-bash-guard.js', bash('rm -rf /'), 'distruttivo');

// ------------------------------------------------ git.forge: valori ammessi

const { configStatus } = require('../lib');
const forgeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-kit-forge-'));
fs.mkdirSync(path.join(forgeDir, '.claude'), { recursive: true });
const forgeFile = path.join(forgeDir, '.claude', 'frontend-kit.json');
[
  ['github ammesso', { forge: 'github' }, false],
  ['gitlab ammesso', { forge: 'gitlab' }, false],
  ['null ammesso (non è un forge)', { forge: null }, false],
  ['valore fuori insieme non ammesso', { forge: 'bitbucket' }, true],
  ['chiave assente da chiedere', {}, true],
].forEach(([label, git, shouldBeMissing]) => {
  fs.writeFileSync(forgeFile, JSON.stringify({ git }));
  const missing = configStatus(forgeDir).missing.includes('git.forge');
  check(`git.forge: ${label}`, missing === shouldBeMissing, `missing=${missing}`);
});
fs.rmSync(forgeDir, { recursive: true, force: true });

// Sottoprogetti annidati: la config usa '/', il percorso del sistema può usare '\\'.
{
  const { projectOf } = require('../lib');
  const dirNested = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-kit-nested-'));
  const prev = process.env.CLAUDE_PROJECT_DIR;
  process.env.CLAUDE_PROJECT_DIR = dirNested;
  const cfgNested = { subprojects: ['apps/web', 'libs/ui'] };
  check('projectOf: sottoprogetto annidato riconosciuto', projectOf(path.join(dirNested, 'apps', 'web', 'src', 'a.ts'), cfgNested) === 'apps/web', 'apps/web non riconosciuto');
  check('projectOf: file fuori da ogni sottoprogetto', projectOf(path.join(dirNested, 'altro', 'a.ts'), cfgNested) === null, 'file esterno attribuito a un sottoprogetto');
  if (prev === undefined) { delete process.env.CLAUDE_PROJECT_DIR; } else { process.env.CLAUDE_PROJECT_DIR = prev; }
  fs.rmSync(dirNested, { recursive: true, force: true });
}

// ------------------------------------------------ .graphifyignore dalla config

const gi = require('../graphify-ignore');
const wantedGi = gi.wantedEntries({ generated: ['dist', '/coverage/', './node_modules'] });
check('graphifyignore: voci dalla config, normalizzate e con graphify-out',
  JSON.stringify(wantedGi) === JSON.stringify(['dist/', 'coverage/', 'node_modules/', 'graphify-out/']),
  `ottenuto ${JSON.stringify(wantedGi)}`);
const created = gi.mergeIgnore(null, ['dist/', 'graphify-out/']);
check('graphifyignore: file nuovo con tutte le voci', created.text.includes('dist/\n') && created.text.includes('graphify-out/\n') && created.added.length === 2, `ottenuto ${created.text}`);
const userFile = '# miei\nbuild/\n/dist\n';
const merged = gi.mergeIgnore(userFile, ['dist/', 'graphify-out/']);
check('graphifyignore: aggiunge solo le mancanti e conserva le righe dell\'utente',
  merged.added.length === 1 && merged.added[0] === 'graphify-out/' && merged.text.startsWith('# miei\nbuild/\n/dist\n') && merged.text.includes('graphify-out/'),
  `ottenuto ${JSON.stringify(merged)}`);
const again = gi.mergeIgnore(merged.text, ['dist/', 'graphify-out/']);
check('graphifyignore: idempotente', again.added.length === 0 && again.text === merged.text, 'ha riscritto un file già completo');

// ------------------------------------------------- copie datate di graphify

const graphifyLib = require('../graphify');
const backupRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-kit-bak-'));
const backupOut = path.join(backupRoot, 'graphify-out');
['2026-10-07', '2026-10-08', '2026-11-04', '2026-11-05', '2026-11-10'].forEach((d) => {
  fs.mkdirSync(path.join(backupOut, d), { recursive: true });
});
fs.mkdirSync(path.join(backupOut, 'cache'), { recursive: true });
check('graphify backup: senza un intero positivo non cancella nulla', graphifyLib.pruneBackups(backupRoot, undefined).length === 0 && graphifyLib.pruneBackups(backupRoot, 0).length === 0 && fs.readdirSync(backupOut).length === 6, 'ha cancellato copie senza limite');
const removedBackups = graphifyLib.pruneBackups(backupRoot, 2);
check('graphify backup: tiene le ultime N per data', JSON.stringify(removedBackups) === JSON.stringify(['2026-11-04', '2026-10-08', '2026-10-07']), `rimosse ${JSON.stringify(removedBackups)}`);
check('graphify backup: lascia le copie recenti e le cartelle non datate', JSON.stringify(fs.readdirSync(backupOut).sort()) === JSON.stringify(['2026-11-05', '2026-11-10', 'cache']), `rimaste ${JSON.stringify(fs.readdirSync(backupOut))}`);
fs.rmSync(backupRoot, { recursive: true, force: true });

const logFile = path.join(os.tmpdir(), `fe-kit-rebuild-${Date.now()}.log`);
fs.writeFileSync(logFile, Array.from({ length: 10 }, (_, i) => `riga ${i + 1}`).join('\n') + '\n');
const removedLines = graphifyLib.pruneLog(3, logFile);
check('graphify log: tiene le ultime N righe', removedLines === 7 && fs.readFileSync(logFile, 'utf8') === 'riga 8\nriga 9\nriga 10\n', `tolte ${removedLines}, contenuto ${JSON.stringify(fs.readFileSync(logFile, 'utf8'))}`);
check('graphify log: senza un intero positivo non tocca il file', graphifyLib.pruneLog(undefined, logFile) === 0 && graphifyLib.pruneLog(0, logFile) === 0, 'ha toccato il log senza limite');
fs.rmSync(logFile, { force: true });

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

// Sceglie il comando giusto per piattaforma: il resto del kit lo usa per i
// comandi di installazione, dove Homebrew non esiste su Windows e winget non
// esiste altrove.
const PLATFORM_HINT = { default: 'brew install gh', win32: 'winget install gh' };
check('platformPick: win32 sceglie la voce dedicata', toolchain.platformPick(PLATFORM_HINT, 'win32') === 'winget install gh', 'non ha scelto win32');
check('platformPick: darwin ricade sul default', toolchain.platformPick(PLATFORM_HINT, 'darwin') === 'brew install gh', 'non ha scelto il default');
check('platformPick: linux ricade sul default', toolchain.platformPick(PLATFORM_HINT, 'linux') === 'brew install gh', 'non ha scelto il default');
check('platformPick: una stringa pura vale per ogni piattaforma', toolchain.platformPick('solo questo', 'win32') === 'solo questo', 'ha alterato una stringa pura');

// L'avvio di sessione non deve attendere la rete: con la cache assente deve
// rispondere subito e lasciare il refresh a un processo in background. Il lock
// precreato tiene il refresh fuori dal test, che misura solo il percorso
// sincrono (la diagnosi inline richiederebbe diversi secondi sulla rete).
// La sezione "senza config" qui sopra ha rimosso la config: il kit è spento e
// session-start non emette nulla. Il test di sessione ne riscrive una.
writeConfig({});
const sessionHome = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-kit-home-'));
fs.mkdirSync(path.join(sessionHome, '.cache', 'frontend-kit'), { recursive: true });
fs.writeFileSync(path.join(sessionHome, '.cache', 'frontend-kit', 'toolchain.lock'), String(Date.now()));
const sessionStart = Date.now();
const sessionOut = execFileSync('node', [path.join(SCRIPTS, 'session-start.js')], {
  input: JSON.stringify({ cwd: root }),
  encoding: 'utf8',
  env: { ...process.env, HOME: sessionHome, CLAUDE_PROJECT_DIR: root },
});
const sessionElapsed = Date.now() - sessionStart;
check('session-start: senza cache non attende la rete', sessionElapsed < 3000, `ha impiegato ${sessionElapsed}ms`);
check('session-start: emette il contesto di sessione', JSON.parse(sessionOut).hookSpecificOutput.hookEventName === 'SessionStart', 'output non riconosciuto');
fs.rmSync(sessionHome, { recursive: true, force: true });

// La cache dei controlli è valida solo per le versioni installate al momento
// del calcolo: un upgrade la rende falsa, e non va mostrata.
{
  const cacheHome = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-kit-cache-'));
  const cacheDir = path.join(cacheHome, '.cache', 'frontend-kit');
  fs.mkdirSync(cacheDir, { recursive: true });
  const toolchainMod = require('../toolchain');
  const marker = 'RIGA-CACHE-MARCATORE';
  const run = (versions) => {
    fs.writeFileSync(path.join(cacheDir, 'toolchain.json'), JSON.stringify({ at: Date.now(), versions, rows: [{ level: 'outdated', what: marker, detail: 'x', fix: 'cmd', scope: 'kit' }] }));
    return execFileSync('node', [path.join(SCRIPTS, 'session-start.js')], { input: JSON.stringify({ cwd: root }), encoding: 'utf8', env: { ...process.env, HOME: cacheHome, CLAUDE_PROJECT_DIR: root } });
  };
  const current = toolchainMod.localVersions();
  check('cache: con versioni uguali la riga in cache viene mostrata', run(current).includes(marker), 'riga assente con versioni uguali');
  check('cache: con versioni cambiate la riga in cache non viene mostrata', !run({ ...current, graphify: '0.0.1' }).includes(marker), 'riga stale mostrata dopo un upgrade');
  fs.rmSync(cacheHome, { recursive: true, force: true });
}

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

// Stato del kit stesso: le righe devono distinguere i due disallineamenti
// (cache vecchia, sorgente vecchio) e tacere quando il kit non è installato.
const KIT = {
  installed: '0.1.3',
  marketplace: 'orchestra-frontend-marketplace',
  source: '0.1.3',
  sourceDir: '/tmp/kit',
  behindOrigin: false,
};

const aligned = toolchain.kitRows(KIT);
check('kit: allineato produce una sola riga ok', aligned.length === 1 && aligned[0].level === 'ok', JSON.stringify(aligned));

const stale = toolchain.kitRows({ ...KIT, installed: '0.1.1' });
check(
  'kit: cache indietro propone plugin update',
  stale.length === 1 && stale[0].level === 'outdated' && stale[0].fix === `claude plugin update frontend-kit@${KIT.marketplace}`,
  JSON.stringify(stale),
);

const behind = toolchain.kitRows({ ...KIT, behindOrigin: true });
check(
  'kit: sorgente indietro propone git pull',
  behind.length === 2 && behind[1].fix === `git -C ${KIT.sourceDir} pull`,
  JSON.stringify(behind),
);

check('kit: non installato non produce righe', toolchain.kitRows({ installed: null }).length === 0, 'riga inattesa');
check(
  'kit: versione installata più avanti del sorgente non propone nulla',
  toolchain.kitRows({ ...KIT, source: '0.1.1' }).every((row) => row.fix === null),
  'proposto un downgrade',
);

// `behindOrigin` su repo veri — senza rete: un bare locale fa da origin.
const gitRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fe-kit-git-'));
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const origin = path.join(gitRoot, 'origin.git');
const work = path.join(gitRoot, 'work');
const clone = path.join(gitRoot, 'clone');

execFileSync('git', ['init', '--bare', '-b', 'main', origin], { stdio: 'ignore' });
execFileSync('git', ['clone', origin, work], { stdio: 'ignore' });
git(work, 'config', 'user.email', 'test@example.com');
git(work, 'config', 'user.name', 'test');
fs.writeFileSync(path.join(work, 'a.txt'), 'uno\n');
git(work, 'add', '.');
git(work, 'commit', '-m', 'primo');
git(work, 'push', '-u', 'origin', 'main');
execFileSync('git', ['clone', origin, clone], { stdio: 'ignore' });

check('behindOrigin: clone allineato', toolchain.behindOrigin(clone) === false, `ottenuto ${toolchain.behindOrigin(clone)}`);

fs.writeFileSync(path.join(work, 'b.txt'), 'due\n');
git(work, 'add', '.');
git(work, 'commit', '-m', 'secondo');
git(work, 'push');
check('behindOrigin: commit nuovi su origin', toolchain.behindOrigin(clone) === true, `ottenuto ${toolchain.behindOrigin(clone)}`);

// Lavoro locale non pushato: siamo avanti, non indietro. Un falso positivo qui
// proporrebbe un `git pull` a ogni sessione a chi sta sviluppando il kit.
git(clone, 'pull', '--ff-only');
git(clone, 'config', 'user.email', 'test@example.com');
git(clone, 'config', 'user.name', 'test');
fs.writeFileSync(path.join(clone, 'c.txt'), 'tre\n');
git(clone, 'add', '.');
git(clone, 'commit', '-m', 'locale');
check('behindOrigin: commit locali non pushati', toolchain.behindOrigin(clone) === false, `ottenuto ${toolchain.behindOrigin(clone)}`);

check('behindOrigin: cartella non git', toolchain.behindOrigin(root) === null, `ottenuto ${toolchain.behindOrigin(root)}`);

fs.rmSync(gitRoot, { recursive: true, force: true });

// CLI del forge: si verifica solo quella del remoto del progetto, e la
// configurazione prevale sul rilevamento dall'URL (un GitLab self-hosted può
// stare su un dominio qualunque).
[
  ['gitlab dichiarato', { git: { forge: 'gitlab' } }, '', 'gitlab'],
  ['github dichiarato', { git: { forge: 'github' } }, '', 'github'],
  ['la configurazione prevale sull\'URL', { git: { forge: 'gitlab' } }, 'https://github.com/a/b.git', 'gitlab'],
  ['none spegne il controllo', { git: { forge: 'none' } }, 'https://github.com/a/b.git', null],
  ['null dichiarato: non è un forge, anche con URL GitHub', { git: { forge: null } }, 'https://github.com/a/b.git', null],
  ['valore non riconosciuto spegne il controllo', { git: { forge: 'bitbucket' } }, '', null],
  ['github dall\'URL', {}, 'git@github.com:a/b.git', 'github'],
  ['gitlab self-hosted dall\'URL', {}, 'https://gitlab.azienda.it/a/b.git', 'gitlab'],
  ['host che non è un forge', {}, 'https://git.azienda.it/a/b.git', null],
  ['nessun remoto', {}, '', null],
].forEach(([label, cfg, url, expected]) => {
  check(`forgeName: ${label}`, toolchain.forgeName(cfg, url) === expected, `ottenuto ${toolchain.forgeName(cfg, url)}`);
});

// L'host serve a interrogare la CLI sull'istanza giusta: `gh` e `glab` tengono
// più istanze nella stessa configurazione ed escono con errore se una qualunque
// non risponde, anche quando quella del progetto è a posto.
[
  ['SSH scp-like', 'git@gitlab.fabrick.dev:gruppo/repo.git', 'gitlab.fabrick.dev'],
  ['HTTPS', 'https://github.com/owner/repo.git', 'github.com'],
  ['HTTPS con utente', 'https://utente@gitlab.azienda.it/g/r.git', 'gitlab.azienda.it'],
  ['SSH con schema e porta', 'ssh://git@gitlab.azienda.it:2222/g/r.git', 'gitlab.azienda.it'],
  ['percorso locale', '/srv/git/repo.git', null],
  ['vuoto', '', null],
].forEach(([label, url, expected]) => {
  check(`remoteHost: ${label}`, toolchain.remoteHost(url) === expected, `ottenuto ${toolchain.remoteHost(url)}`);
});

check('forgeRows: nessun forge, nessuna riga', toolchain.forgeRows(null).length === 0, 'riga inattesa');

const HOST = 'gitlab.fabrick.dev';
const FORGE = {
  name: 'gitlab',
  label: 'GitLab',
  cli: 'glab',
  install: 'brew install glab',
  host: HOST,
  login: `glab auth login --hostname ${HOST}`,
};
[
  ['CLI assente propone l\'installazione', { ...FORGE, installed: false, authenticated: null }, 'missing', 'brew install glab'],
  ['CLI non autenticata propone il login sull\'host giusto', { ...FORGE, installed: true, authenticated: false }, 'missing', `glab auth login --hostname ${HOST}`],
  ['CLI pronta non propone nulla', { ...FORGE, installed: true, authenticated: true }, 'ok', null],
].forEach(([label, state, level, fix]) => {
  const [row] = toolchain.forgeRows(state);
  check(`forgeRows: ${label}`, row.level === level && row.fix === fix, `ottenuto ${JSON.stringify(row)}`);
});

check(
  'forgeRows: la riga nomina l\'host, non la sola CLI',
  toolchain.forgeRows({ ...FORGE, installed: true, authenticated: true })[0].detail.includes(HOST),
  'host assente dalla riga',
);

check(
  'forgeRows: le righe sono marcate project, per non finire in una cache condivisa',
  toolchain.forgeRows({ ...FORGE, installed: true, authenticated: true }).every((row) => row.scope === 'project'),
  'riga senza scope project',
);

// Senza `origin` non c'è forge da verificare. Il progetto va puntato con
// CLAUDE_PROJECT_DIR come fa la CLI: il rilevamento guarda il remoto del
// progetto aperto, non la directory da cui gira il processo.
const previousProjectDir = process.env.CLAUDE_PROJECT_DIR;
process.env.CLAUDE_PROJECT_DIR = root;
check(
  'forge: repository senza remoto non produce righe',
  toolchain.forgeRows(toolchain.forge({}, false)).length === 0,
  'riga di forge su un repository senza remoto',
);
if (previousProjectDir === undefined) {
  delete process.env.CLAUDE_PROJECT_DIR;
} else {
  process.env.CLAUDE_PROJECT_DIR = previousProjectDir;
}

// ----------------------------------------------------------------------- rtk

check('rtkRows: CLI assente produce una sola riga', toolchain.rtkRows({ installed: false }).length === 1 && toolchain.rtkRows({ installed: false })[0].fix === 'brew install rtk', 'riga inattesa per CLI assente');

const RTK_OK = { installed: true, version: '0.45.0', hookInstalled: true, latest: null };
check('rtkRows: CLI e hook presenti, sole righe ok', toolchain.rtkRows(RTK_OK).every((row) => row.level === 'ok' && row.fix === null), 'una riga non ok con tutto a posto');
check('rtkRows: CLI aggiornata senza latest nota', toolchain.rtkRows(RTK_OK).find((row) => row.what === 'rtk (CLI)').level === 'ok', 'riga outdated senza un confronto possibile');

const rtkOutdated = toolchain.rtkRows({ ...RTK_OK, latest: '1.1.0' }).find((row) => row.what === 'rtk (CLI)');
check('rtkRows: CLI da aggiornare propone brew upgrade', rtkOutdated.level === 'outdated' && rtkOutdated.fix === 'brew upgrade rtk', JSON.stringify(rtkOutdated));

const rtkNoHook = toolchain.rtkRows({ ...RTK_OK, hookInstalled: false }).find((row) => row.what === 'rtk (hook Claude Code)');
check('rtkRows: hook assente segnalato come missing', rtkNoHook.level === 'missing' && typeof rtkNoHook.fix === 'string' && rtkNoHook.fix.length > 0, JSON.stringify(rtkNoHook));

// -------------------------------------------------------------------- caveman

check('cavemanRows: CLI assente produce una sola riga', toolchain.cavemanRows({ cliInstalled: false }).length === 1 && toolchain.cavemanRows({ cliInstalled: false })[0].fix === 'npm install -g @caveman-ai/cli', 'riga inattesa per CLI assente');

const CAVEMAN_OK = { cliInstalled: true, version: '1.2.1', ready: true, hooksInstalled: true, mcpConnected: true };
check('cavemanRows: tutto a posto, sole righe ok', toolchain.cavemanRows(CAVEMAN_OK).every((row) => row.level === 'ok' && row.fix === null), 'una riga non ok con tutto a posto');
check('cavemanRows: tutto a posto produce 4 righe', toolchain.cavemanRows(CAVEMAN_OK).length === 4, `ottenute ${toolchain.cavemanRows(CAVEMAN_OK).length}`);

const binariMancanti = toolchain.cavemanRows({ ...CAVEMAN_OK, ready: false }).find((row) => row.what === 'caveman (binari locali)');
check('cavemanRows: binari mancanti propongono setup --install', binariMancanti.level === 'missing' && binariMancanti.fix === 'caveman setup --install', JSON.stringify(binariMancanti));

const hookMancante = toolchain.cavemanRows({ ...CAVEMAN_OK, hooksInstalled: false }).find((row) => row.what === 'caveman (hook Claude Code)');
check('cavemanRows: hook mancante propone hooks install', hookMancante.level === 'missing' && hookMancante.fix === 'caveman hooks install claude', JSON.stringify(hookMancante));

const mcpAssente = toolchain.cavemanRows({ ...CAVEMAN_OK, mcpConnected: false }).find((row) => row.what === 'caveman (MCP)');
check('cavemanRows: MCP non connesso propone mcp install', mcpAssente.level === 'missing' && mcpAssente.fix === 'caveman mcp install claude --server caveman', JSON.stringify(mcpAssente));

// ------------------------------------------------------------------- graphify

const graphify = require('../graphify');

// Cartella di progetto a sé: queste verifiche hanno bisogno di un `.git` e di
// un `graphify-out/` propri, che nel progetto condiviso dagli altri test
// cambierebbero il risultato di chi viene dopo.
function scratch(name, files) {
  const dir = path.join(root, '.graphify', name);
  Object.keys(files).forEach((relative) => {
    const file = path.join(dir, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof files[relative] === 'string' ? files[relative] : JSON.stringify(files[relative]));
  });
  return dir;
}

// La potatura è l'unica parte del grafo che scrive il kit: toglie i nodi che al
// progetto non appartengono. Sbagliarla non dà errore — dà analisi che passano
// da codice inesistente.
const toPrune = scratch('potatura', {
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

check('prune: rimuove i nodi senza file nel progetto', graphify.prune(toPrune) === 3, 'conteggio dei nodi rimossi diverso da 3');
const potato = JSON.parse(fs.readFileSync(path.join(toPrune, 'graphify-out', 'graph.json'), 'utf8'));
check('prune: tiene i nodi con un file che esiste', potato.nodes.length === 1 && potato.nodes[0].id === 'vivo', `rimasti ${JSON.stringify(potato.nodes)}`);
// Dopo un passaggio in d3 gli estremi di un arco non sono più l'id ma il nodo:
// leggerli in un modo solo lascerebbe archi appesi a nodi che non ci sono più.
check('prune: scarta gli archi verso i nodi rimossi, anche in forma di oggetto', potato.links.length === 1, `rimasti ${JSON.stringify(potato.links)}`);
check('prune: su un grafo già pulito non tocca nulla', graphify.prune(toPrune) === 0, 'ha rimosso qualcosa da un grafo pulito');
check('prune: senza grafo non fallisce', graphify.prune(scratch('senza-grafo', { 'src/a.ts': '' })) === 0, 'eccezione o conteggio inatteso');

// Il lock esiste perché l'hook scatta a ogni modifica: due `graphify update`
// sullo stesso graph.json si sovrascrivono a vicenda.
const locked = scratch('lock', { 'graphify-out/graph.json': { nodes: [], links: [] } });
check('withLock: entra quando è libero', graphify.withLock(locked, () => 'fatto') === 'fatto', 'non è entrato');
check('withLock: rilascia all\'uscita', graphify.withLock(locked, () => 'fatto') === 'fatto', 'lock non rilasciato dal giro precedente');
fs.writeFileSync(path.join(locked, 'graphify-out', '.frontend-kit-refresh.lock'), String(process.pid));
check('withLock: non entra se un altro rebuild è vivo', graphify.withLock(locked, () => 'fatto') === null, 'è entrato con il lock occupato');
// Un lock lasciato indietro da un processo ucciso non deve bloccare per sempre.
fs.writeFileSync(path.join(locked, 'graphify-out', '.frontend-kit-refresh.lock'), '999999');
check('withLock: scavalca il lock di un processo morto', graphify.withLock(locked, () => 'fatto') === 'fatto', 'bloccato da un lock orfano');

// I git hook di graphify coprono ciò che l'hook di sessione non vede: commit a
// mano, pull, cambio di branch.
const senzaGit = scratch('senza-git', { 'src/a.ts': '' });
check('missingGitHooks: fuori da un repository non propone nulla', graphify.missingGitHooks(senzaGit) === null, 'ha risposto su una cartella senza .git');
const conGit = scratch('con-git', { '.git/config': '', 'src/a.ts': '' });
check('missingGitHooks: repository senza hook li elenca tutti', graphify.missingGitHooks(conGit).length === Object.keys(graphify.GIT_HOOKS).length, `ottenuti ${JSON.stringify(graphify.missingGitHooks(conGit))}`);
fs.mkdirSync(path.join(conGit, '.git', 'hooks'), { recursive: true });
Object.keys(graphify.GIT_HOOKS).forEach((name) => {
  fs.writeFileSync(path.join(conGit, '.git', 'hooks', name), '# graphify-hook-start\n');
});
check('missingGitHooks: riconosce gli hook già installati', graphify.missingGitHooks(conGit).length === 0, `ottenuti ${JSON.stringify(graphify.missingGitHooks(conGit))}`);
fs.unlinkSync(path.join(conGit, '.git', 'hooks', 'post-merge'));
check('missingGitHooks: elenca solo quelli che mancano', JSON.stringify(graphify.missingGitHooks(conGit)) === '["post-merge"]', `ottenuti ${JSON.stringify(graphify.missingGitHooks(conGit))}`);

// La decisione dell'hook sta qui, fuori dall'hook, perché il resto è solo
// lanciare un processo staccato: è questa che va protetta dalle regressioni.
const conGrafo = path.join(root, '.graphify', 'target');
fs.mkdirSync(path.join(conGrafo, 'graphify-out'), { recursive: true });
fs.writeFileSync(path.join(conGrafo, 'graphify-out', 'graph.json'), '{"nodes":[],"links":[]}');
['src/app.ts', 'dist/app.js', 'graphify-out/graph.json', 'src/stile.scss'].forEach((relative) => {
  const file = path.join(conGrafo, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
});
const progetti = { subprojects: ['.graphify/target'], generated: ['dist', 'node_modules'] };
writeConfig(progetti);
const previousForGraphify = process.env.CLAUDE_PROJECT_DIR;
process.env.CLAUDE_PROJECT_DIR = root;
[
  ['un sorgente fa rigenerare', 'src/app.ts', '.graphify/target'],
  ['uno stile fa rigenerare', 'src/stile.scss', '.graphify/target'],
  ['un file generato no', 'dist/app.js', null],
  ['il grafo stesso no, sarebbe un ciclo', 'graphify-out/graph.json', null],
].forEach(([label, relative, expected]) => {
  const got = graphify.targetOf(path.join(conGrafo, relative), progetti);
  check(`targetOf: ${label}`, got === expected, `atteso ${expected}, ottenuto ${got}`);
});
check('targetOf: un file che non esiste più non fa nulla', graphify.targetOf(path.join(conGrafo, 'src/sparito.ts'), progetti) === null, 'ha risposto su un file inesistente');
check('targetOf: fuori dai sottoprogetti dichiarati non fa nulla', graphify.targetOf(path.join(root, 'src', 'fuori.ts'), progetti) === null, 'ha risposto su un file fuori dai sottoprogetti');
// Il kit tiene allineato un grafo che esiste, non ne costruisce uno: senza
// `graphify-out/` l'hook deve restare zitto, altrimenti la prima modifica in un
// progetto qualunque lancerebbe un'estrazione che nessuno ha chiesto.
fs.rmSync(path.join(conGrafo, 'graphify-out'), { recursive: true, force: true });
check('targetOf: senza grafo non costruisce nulla', graphify.targetOf(path.join(conGrafo, 'src/app.ts'), progetti) === null, 'ha chiesto un rebuild senza grafo');

check(
  'graphifyHookRows: senza grafo il kit segnala il grafo da generare',
  toolchain.graphifyHookRows(progetti).some((row) => row.level === 'missing' && /graphify update \.\)?$/.test(row.fix)),
  `righe ${JSON.stringify(toolchain.graphifyHookRows(progetti))}`,
);
if (previousForGraphify === undefined) {
  delete process.env.CLAUDE_PROJECT_DIR;
} else {
  process.env.CLAUDE_PROJECT_DIR = previousForGraphify;
}

// L'hook non deve intervenire su nulla di tutto questo: è muto per definizione,
// e il rebuild vero gira staccato (qui si verifica la decisione, sopra).
silent('post-graphify-refresh: payload senza file non fa nulla', 'post-graphify-refresh.js', { tool_name: 'Edit', tool_input: {} });
silent('post-graphify-refresh: file inesistente non fa nulla', 'post-graphify-refresh.js', { tool_name: 'Write', tool_input: { file_path: path.join(root, 'mai-esistito.ts') } });

// ------------------------------------------------------- robustezza degli hook

// Un hook riceve qualunque cosa la CLI gli passi, inclusi payload senza i campi
// attesi. Un'eccezione non blocca il turno ma lo sporca con uno stack trace, e
// un hook che muore smette anche di fare la guardia: l'exit code deve restare
// 0 (nessun intervento) o 2 (blocco motivato), mai 1.
const HOOKS = [
  'post-graphify-refresh.js',
  'pre-bash-guard.js',
  'pre-commit-reminder.js',
  'pre-file-guard.js',
  'pre-secret-guard.js',
  'post-edit-lint.js',
  'post-scss-lint.js',
  'post-i18n-parity.js',
  'stop-test-reminder.js',
];

[
  ['payload vuoto', {}],
  ['senza tool_input', { tool_name: 'Bash' }],
  ['tool_input vuoto', { tool_name: 'Bash', tool_input: {} }],
  ['tool_input null', { tool_name: 'Write', tool_input: null }],
].forEach(([label, payload]) => {
  HOOKS.forEach((hook) => {
    const result = run(hook, payload);
    check(
      `robustezza: ${hook} sopravvive a ${label}`,
      result.code === 0 || result.code === 2,
      `uscito con code=${result.code}: ${result.stderr.trim().split('\n')[0] || '(nessun errore)'}`,
    );
  });
});

// Il kit dichiara i due MCP nel manifest: se il file sparisce, Figma e Jira
// smettono silenziosamente di essere forniti.
const manifest = JSON.parse(fs.readFileSync(path.join(SCRIPTS, '..', '.claude-plugin', 'plugin.json'), 'utf8'));
check('manifest: dichiara mcpServers', manifest.mcpServers === './.mcp.json', `ottenuto ${manifest.mcpServers}`);
const mcp = JSON.parse(fs.readFileSync(path.join(SCRIPTS, '..', '.mcp.json'), 'utf8'));
check('mcp: figma e atlassian presenti', Boolean(mcp.mcpServers.figma && mcp.mcpServers.atlassian), `ottenuti ${Object.keys(mcp.mcpServers).join(', ')}`);

// Gli script di presets/scripts/ finiscono nel repository dell'utente: una loro
// regressione si scopre là, non qui, quindi vanno verificati come codice.
const PRESET_SCRIPTS = path.join(SCRIPTS, '..', 'presets', 'scripts');

// Script Node, non bash: girano identici su macOS, Linux e Windows, senza
// bisogno di Git Bash o WSL.
['generate-ssl-cert.js', 'check-ssl-cert.js'].forEach((name) => {
  const file = path.join(PRESET_SCRIPTS, 'ssl', name);
  check(`ssl: ${name} presente`, fs.existsSync(file), `atteso in ${file}`);
  let syntax = null;
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    syntax = (err.stderr || '').toString().trim();
  }
  check(`ssl: ${name} ha sintassi JavaScript valida`, syntax === null, syntax || '');
});

const sslSources = ['generate-ssl-cert.js', 'check-ssl-cert.js']
  .map((name) => fs.readFileSync(path.join(PRESET_SCRIPTS, 'ssl', name), 'utf8'))
  .join('\n');

// `mkcert -install` tocca il trust store di sistema. Gli script lo nominano per
// dire all'utente di eseguirlo, ma non devono eseguirlo mai da soli: è la regola
// che fe-kit-new dichiara, e qui la si rende non violabile per distrazione.
// Le righe di commento e i `console.log` che lo citano nei messaggi non
// contano come esecuzione: solo una riga che lo invoca davvero deve far
// fallire il controllo.
const executesMkcertInstall = sslSources.split('\n').some((line) => {
  const trimmed = line.trim();
  if (trimmed.startsWith('//') || /console\.log/.test(trimmed)) return false;
  return /mkcert\s+-install/.test(trimmed);
});
check(
  'ssl: nessuno script esegue mkcert -install',
  !executesMkcertInstall,
  'uno degli script esegue mkcert -install fuori da un commento o da un messaggio',
);

check(
  'ssl: check richiama generate per la rigenerazione',
  fs.readFileSync(path.join(PRESET_SCRIPTS, 'ssl', 'check-ssl-cert.js'), 'utf8').includes('generate-ssl-cert.js'),
  'check-ssl-cert.js non invoca più generate-ssl-cert.js',
);

const npmLockFile = path.join(PRESET_SCRIPTS, 'npm-lock', 'sync-npm-lock.js');
check('npm-lock: sync-npm-lock.js presente', fs.existsSync(npmLockFile), `atteso in ${npmLockFile}`);
let npmLockSyntax = null;
try {
  execFileSync(process.execPath, ['--check', npmLockFile], { stdio: 'pipe' });
} catch (err) {
  npmLockSyntax = (err.stderr || '').toString().trim();
}
check('npm-lock: sync-npm-lock.js ha sintassi JavaScript valida', npmLockSyntax === null, npmLockSyntax || '');

const fragmentFile = path.join(PRESET_SCRIPTS, 'changelog', 'package-json-fragment.json');
let fragment = null;
try {
  fragment = JSON.parse(fs.readFileSync(fragmentFile, 'utf8'));
} catch (err) {
  fragment = null;
}
check('changelog: il frammento è JSON valido', fragment !== null, `${fragmentFile} non è parsabile`);
check(
  'changelog: il frammento dichiara gli script e la config',
  Boolean(fragment && fragment.scripts && fragment.scripts.changelog && fragment['auto-changelog']),
  'mancano scripts.changelog o il blocco auto-changelog',
);
check(
  'changelog: il template dichiarato nel frammento esiste',
  Boolean(fragment) && fs.existsSync(path.join(PRESET_SCRIPTS, 'changelog', fragment['auto-changelog'].template)),
  `template ${fragment && fragment['auto-changelog'].template} non trovato accanto al frammento`,
);

fs.rmSync(root, { recursive: true, force: true });

process.stdout.write(`\n${passed} verifiche superate, ${failures} fallite\n`);
process.exit(failures > 0 ? 1 : 0);
