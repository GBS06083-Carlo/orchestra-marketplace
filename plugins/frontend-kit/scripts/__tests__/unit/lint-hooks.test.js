// Hook che controllano il codice dopo una modifica (post-edit-lint,
// post-scss-lint, post-i18n-parity): regole per framework e major, design
// system, parità dei locale, e il caso del riferimento i18n.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { writeFile } = require('./fixtures');
const { project, writeTo, bash, assertWarns, assertAllows, assertBlocks, run } = require('./suite-helpers');

const EDIT = 'post-edit-lint.js';
const SCSS = 'post-scss-lint.js';
const I18N = 'post-i18n-parity.js';
const BASH_GUARD = 'pre-bash-guard.js';
const ANGULAR_JEST = { framework: { name: 'angular', version: 20 }, packageManager: 'pnpm', test: { runner: 'jest', command: 'pnpm test', threshold: 95 } };
const DS_PREFIX = { i18n: { dir: 'src/assets/i18n', reference: 'it-IT.json' }, styles: { varPrefix: '--ds-', requireFallback: true, designSystem: null } };

// --- post-edit-lint: Angular 20 con Jest --------------------------------------

test('post-edit: ternario segnalato', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertWarns(dir, EDIT, writeTo(dir, 'src/a.ts', 'const x = cond ? 1 : 2;\n'), 'ternario');
});

test('post-edit: constructor injection segnalata', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertWarns(dir, EDIT, writeTo(dir, 'src/b.ts', 'constructor(private svc: Service) {}\n'), 'inject()');
});

test('post-edit: allowSignalWrites segnalato dalla major 19 in su', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertWarns(dir, EDIT, writeTo(dir, 'src/c.ts', 'effect(() => {}, { allowSignalWrites: true });\n'), 'allowSignalWrites');
});

test('post-edit: isDevMode in un helper segnalato', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertWarns(dir, EDIT, writeTo(dir, 'src/d.ts', 'const dev = () => isDevMode();\n'), 'isDevMode()');
});

test('post-edit: vi.fn in un progetto Jest segnalato', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertWarns(dir, EDIT, writeTo(dir, 'src/e.spec.ts', 'const spy = vi.fn();\n'), 'Vitest in un progetto Jest');
});

test('post-edit: jest.fn in un progetto Jest permesso', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertAllows(dir, EDIT, writeTo(dir, 'src/f.spec.ts', 'const spy = jest.fn();\n'));
});

test('post-edit: codice conforme permesso', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertAllows(dir, EDIT, writeTo(dir, 'src/g.ts', 'const svc = inject(Service);\nif (ok) {\n  run();\n}\n'));
});

test('post-edit: ternario dentro una stringa ignorato', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertAllows(dir, EDIT, writeTo(dir, 'src/h.ts', "const label = 'a ? b : c';\n"));
});

// Un conditional type ha la forma di un ternario, ma è l'unico modo di
// esprimere quel tipo: vietarlo vieterebbe TypeScript.
test('post-edit: conditional type non è un ternario', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertAllows(dir, EDIT, writeTo(dir, 'src/h2.ts', 'type Unwrap<T> = T extends Promise<infer U> ? U : T;\n'));
});

test('post-edit: conditional type dentro una interface', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertAllows(dir, EDIT, writeTo(dir, 'src/h3.ts', 'interface Box<T> {\n  value: T extends string ? string : number;\n}\n'));
});

test('post-edit: conditional type su più righe', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertAllows(dir, EDIT, writeTo(dir, 'src/h4.ts', 'type Id<T> =\n  T extends { id: infer I } ? I : never;\n'));
});

test('post-edit: ternario in una riga che dichiara un tipo resta segnalato', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertWarns(dir, EDIT, writeTo(dir, 'src/h5.ts', 'const x: string = cond ? a : b;\n'), 'ternario');
});

// --- post-scss-lint -------------------------------------------------------------

test('post-scss: var senza fallback segnalata', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertWarns(dir, SCSS, writeTo(dir, 'src/a.scss', '.x { padding: var(--ds-spacing-large); }\n'), 'senza fallback');
});

test('post-scss: hex hardcoded segnalato', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertWarns(dir, SCSS, writeTo(dir, 'src/b.scss', '.x { color: #ff0000; }\n'), 'hex hardcoded');
});

test('post-scss: var con fallback permessa', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertAllows(dir, SCSS, writeTo(dir, 'src/c.scss', '.x { padding: var(--ds-spacing-large, 2rem); }\n'));
});

test('post-scss: hex dentro una custom property permesso', () => {
  const dir = project({ ...ANGULAR_JEST, ...DS_PREFIX });
  assertAllows(dir, SCSS, writeTo(dir, 'src/d.scss', ':root { --local-accent: #ff0000; }\n'));
});

test('post-scss (senza design system): var senza fallback permessa', () => {
  const dir = project({ framework: { name: 'angular', version: 22 }, packageManager: 'pnpm', test: { runner: 'vitest', command: 'pnpm test' }, i18n: { dir: 'src/assets/i18n', reference: 'it-IT.json' }, styles: { varPrefix: null, requireFallback: false } });
  assertAllows(dir, SCSS, writeTo(dir, 'src/e.scss', '.x { padding: var(--spacing-large); }\n'));
});

test('post-scss (senza design system): hex comunque segnalato', () => {
  const dir = project({ framework: { name: 'angular', version: 22 }, packageManager: 'pnpm', test: { runner: 'vitest', command: 'pnpm test' }, i18n: { dir: 'src/assets/i18n', reference: 'it-IT.json' }, styles: { varPrefix: null, requireFallback: false } });
  assertWarns(dir, SCSS, writeTo(dir, 'src/f.scss', '.x { color: #00ff00; }\n'), 'hex hardcoded');
});

// --- preset del design system ---------------------------------------------------

const PRESETS = path.resolve(__dirname, '..', '..', '..', 'presets', 'design-system');
const readPreset = (name) => JSON.parse(fs.readFileSync(path.join(PRESETS, name), 'utf8'));

test('preset dls: pacchetto, prefisso e classe radice corretti', () => {
  const dls = readPreset('dls.json');
  assert.strictEqual(dls.package, '@fabrick/orc-dls-library');
  assert.strictEqual(dls.styles.varPrefix, '--fbk-gbs-dls-');
  assert.strictEqual(dls.htmlRootClass, 'fbk-gbs-dls');
});

test('preset ds-unico: pacchetto corretto e nessun prefisso fisso', () => {
  const dsUnico = readPreset('ds-unico.json');
  assert.strictEqual(dsUnico.package, '@fabrick/component-library');
  assert.strictEqual(dsUnico.styles.varPrefix, null);
  assert.strictEqual(dsUnico.styles.globalStyles.length, 4);
});

const DLS = { framework: { name: 'angular', version: 20 }, packageManager: 'pnpm', test: { runner: 'jest', command: 'pnpm test' }, i18n: { dir: 'src/assets/i18n', reference: 'it-IT.json' }, styles: { varPrefix: '--fbk-gbs-dls-', requireFallback: true, designSystem: 'dls' } };

test('post-scss (dls): var senza fallback segnalata con il prefisso fisso', () => {
  const dir = project(DLS);
  assertWarns(dir, SCSS, writeTo(dir, 'src/dls-a.scss', '.x { padding: var(--fbk-gbs-dls-spacing-large); }\n'), 'senza fallback');
});

test('post-scss (dls): hex hardcoded segnalato con il prefisso fisso', () => {
  const dir = project(DLS);
  assertWarns(dir, SCSS, writeTo(dir, 'src/dls-b.scss', '.x { color: #112233; }\n'), 'var(--fbk-gbs-dls-*)');
});

test('post-scss (dls): il token suggerito nel messaggio esiste davvero', () => {
  const dir = project(DLS);
  assertWarns(dir, SCSS, writeTo(dir, 'src/dls-c.scss', '.x { padding: var(--fbk-gbs-dls-spacing-large); }\n'), 'var(--fbk-gbs-dls-spacing-large, 2rem)');
});

const DSU = { framework: { name: 'angular', version: 20 }, packageManager: 'pnpm', test: { runner: 'jest', command: 'pnpm test' }, i18n: { dir: 'src/assets/i18n', reference: 'it-IT.json' }, styles: { varPrefix: null, requireFallback: false, designSystem: 'ds-unico' } };

test('post-scss (ds-unico): var senza fallback permessa, nessun prefisso fisso', () => {
  const dir = project(DSU);
  assertAllows(dir, SCSS, writeTo(dir, 'src/dsu-a.scss', '.x { padding: var(--color-absolute-white); }\n'));
});

test('post-scss (ds-unico): hex hardcoded comunque segnalato', () => {
  const dir = project(DSU);
  assertWarns(dir, SCSS, writeTo(dir, 'src/dsu-b.scss', '.x { color: #112233; }\n'), 'token del design system');
});

// --- React / npm ------------------------------------------------------------------

const REACT = { framework: { name: 'react' }, packageManager: 'npm', test: { runner: 'vitest', command: 'npm test', threshold: 80 } };

test('pre-bash (npm): npm install permesso', () => {
  const dir = project(REACT);
  assertAllows(dir, BASH_GUARD, bash(dir, 'npm install'));
});

test('pre-bash (npm): pnpm bloccato', () => {
  const dir = project(REACT);
  assertBlocks(dir, BASH_GUARD, bash(dir, 'pnpm install'), 'solo npm');
});

test('post-edit (non-angular): constructor injection permessa', () => {
  const dir = project(REACT);
  assertAllows(dir, EDIT, writeTo(dir, 'src/k.ts', 'constructor(private svc: Service) {}\n'));
});

test('post-edit (non-angular): ternario segnalato comunque', () => {
  const dir = project(REACT);
  assertWarns(dir, EDIT, writeTo(dir, 'src/l.ts', 'const x = cond ? 1 : 2;\n'), 'ternario');
});

// framework è atomico: senza quella clausola il merge ricorsivo avrebbe
// cucito addosso la versione Angular ai progetti non-Angular.
test('post-edit (react): allowSignalWrites non riguarda un progetto non-Angular', () => {
  const dir = project(REACT);
  assertAllows(dir, EDIT, writeTo(dir, 'src/m.ts', 'effect(() => {}, { allowSignalWrites: true });\n'));
});

// --- regole legate alla major -----------------------------------------------------

test('post-edit (ng18): allowSignalWrites permesso, rimosso solo dalla 19', () => {
  const dir = project({ framework: { name: 'angular', version: 18 }, packageManager: 'pnpm', test: { runner: 'jest', command: 'pnpm test' } });
  assertAllows(dir, EDIT, writeTo(dir, 'src/n.ts', 'effect(() => {}, { allowSignalWrites: true });\n'));
});

test('post-edit (ng18): inject() resta richiesto', () => {
  const dir = project({ framework: { name: 'angular', version: 18 }, packageManager: 'pnpm', test: { runner: 'jest', command: 'pnpm test' } });
  assertWarns(dir, EDIT, writeTo(dir, 'src/o.ts', 'constructor(private svc: Service) {}\n'), 'inject()');
});

test('post-edit (ng19): allowSignalWrites segnalato', () => {
  const dir = project({ framework: { name: 'angular', version: 19 }, packageManager: 'pnpm', test: { runner: 'jest', command: 'pnpm test' } });
  assertWarns(dir, EDIT, writeTo(dir, 'src/p.ts', 'effect(() => {}, { allowSignalWrites: true });\n'), 'allowSignalWrites');
});

test('post-edit (versione non dichiarata): regole versionate tutte attive', () => {
  const dir = project({ framework: { name: 'angular', version: null }, packageManager: 'pnpm', test: { runner: 'jest', command: 'pnpm test' } });
  assertWarns(dir, EDIT, writeTo(dir, 'src/q.ts', 'effect(() => {}, { allowSignalWrites: true });\n'), 'allowSignalWrites');
});

// --- parità i18n -------------------------------------------------------------------

function i18nProject(i18n) {
  const dir = project({ ...ANGULAR_JEST, i18n });
  writeFile(path.join(dir, 'src', 'assets', 'i18n', 'it-IT.json'), JSON.stringify({ a: { b: '1' }, c: '2' }));
  return dir;
}

test('i18n: chiave mancante segnalata', () => {
  const dir = i18nProject({ dir: 'src/assets/i18n', reference: 'it-IT.json' });
  assertWarns(dir, I18N, writeTo(dir, 'src/assets/i18n/en-GB.json', JSON.stringify({ a: { b: '1' } })), 'chiavi mancanti');
});

test('i18n: locale allineato permesso', () => {
  const dir = i18nProject({ dir: 'src/assets/i18n', reference: 'it-IT.json' });
  assertAllows(dir, I18N, writeTo(dir, 'src/assets/i18n/fr-FR.json', JSON.stringify({ a: { b: '1' }, c: '2' })));
});

test('i18n: chiave in più segnalata', () => {
  const dir = i18nProject({ dir: 'src/assets/i18n', reference: 'it-IT.json' });
  assertWarns(dir, I18N, writeTo(dir, 'src/assets/i18n/de-DE.json', JSON.stringify({ a: { b: '1' }, c: '2', d: '3' })), 'in più');
});

// Il locale sorgente non ha un default sensato: senza, o con un nome sbagliato,
// l'hook deve dirlo invece di spegnere il controllo in silenzio.
test('i18n: riferimento non dichiarato viene segnalato', () => {
  const dir = i18nProject({ dir: 'src/assets/i18n', reference: null });
  assertWarns(dir, I18N, writeTo(dir, 'src/assets/i18n/nb-NO.json', JSON.stringify({ a: '1' })), 'non è dichiarato');
});

test('i18n: riferimento inesistente viene segnalato', () => {
  const dir = i18nProject({ dir: 'src/assets/i18n', reference: 'sv-SE.json' });
  assertWarns(dir, I18N, writeTo(dir, 'src/assets/i18n/nn-NO.json', JSON.stringify({ a: '1' })), 'non esiste');
});

// --- config scritta nel vecchio formato `preset` ------------------------------

test('legacy angular-vitest: runner dedotto dal preset (jest.fn segnalato)', () => {
  const dir = project({ preset: 'angular-vitest', packageManager: 'pnpm', test: { command: 'pnpm test', threshold: 95 } }, { raw: true });
  assertWarns(dir, EDIT, writeTo(dir, 'src/r.spec.ts', 'const spy = jest.fn();\n'), 'Jest in un progetto Vitest');
});

test('legacy angular-vitest: framework dedotto dal preset (inject() richiesto)', () => {
  const dir = project({ preset: 'angular-vitest', packageManager: 'pnpm', test: { command: 'pnpm test', threshold: 95 } }, { raw: true });
  assertWarns(dir, EDIT, writeTo(dir, 'src/s.ts', 'constructor(private svc: Service) {}\n'), 'inject()');
});

test('legacy react-vitest: regole Angular spente', () => {
  const dir = project({ preset: 'react-vitest', packageManager: 'pnpm', test: { command: 'pnpm test', threshold: 95 } }, { raw: true });
  assertAllows(dir, EDIT, writeTo(dir, 'src/t.ts', 'constructor(private svc: Service) {}\n'));
});

// Con entrambi gli schemi presenti vince quello nuovo.
test('legacy: framework esplicito prevale sul preset', () => {
  const dir = project({ framework: { name: 'react' }, packageManager: 'pnpm', test: { runner: 'vitest', command: 'pnpm test', threshold: 95 } }, { raw: true });
  assertAllows(dir, EDIT, writeTo(dir, 'src/u.ts', 'constructor(private svc: Service) {}\n'));
});

void run;
void assert;

// --- parità i18n: un file per namespace dentro una cartella per lingua --------------------
// È il layout predefinito di i18next: `locales/<lingua>/<namespace>.json`.

function nestedProject(reference = 'it') {
  const dir = project({ framework: { name: 'react', version: 19 }, i18n: { dir: 'public/locales', reference } });
  writeFile(path.join(dir, 'public', 'locales', 'it', 'common.json'), JSON.stringify({ a: { b: '1' }, c: '2' }));
  return dir;
}

test('i18n annidato: chiave mancante in un\'altra lingua segnalata', () => {
  const dir = nestedProject();
  assertWarns(dir, I18N, writeTo(dir, 'public/locales/en/common.json', JSON.stringify({ a: { b: '1' } })), 'chiavi mancanti');
});

test('i18n annidato: lingua allineata permessa, anche con file e cartelle estranei', () => {
  const dir = nestedProject();
  writeFile(path.join(dir, 'public', 'locales', 'index.json'), '{}');
  writeTo(dir, 'public/locales/fr/common.json', JSON.stringify({ a: { b: '1' }, c: '2' }));
  assertAllows(dir, I18N, writeTo(dir, 'public/locales/en/common.json', JSON.stringify({ a: { b: '1' }, c: '2' })));
});

test('i18n annidato: chiave in più segnalata, con il nome della lingua', () => {
  const dir = nestedProject();
  assertWarns(dir, I18N, writeTo(dir, 'public/locales/de/common.json', JSON.stringify({ a: { b: '1' }, c: '2', d: '3' })), 'de: 0 chiavi mancanti');
});

test('i18n annidato: il riferimento può portare il suffisso .json', () => {
  const dir = nestedProject('it.json');
  assertWarns(dir, I18N, writeTo(dir, 'public/locales/en/common.json', JSON.stringify({ a: { b: '1' } })), 'chiavi mancanti');
});

test('i18n annidato: una lingua senza il namespace è segnalata', () => {
  const dir = nestedProject();
  writeFile(path.join(dir, 'public', 'locales', 'es', 'other.json'), '{}');
  assertWarns(dir, I18N, writeTo(dir, 'public/locales/it/common.json', JSON.stringify({ a: { b: '1' }, c: '2' })), 'es: file common.json mancante');
});

test('i18n annidato: JSON non valido in un\'altra lingua segnalato', () => {
  const dir = nestedProject();
  writeFile(path.join(dir, 'public', 'locales', 'pt', 'common.json'), '{non json');
  assertWarns(dir, I18N, writeTo(dir, 'public/locales/it/common.json', JSON.stringify({ a: { b: '1' }, c: '2' })), 'JSON non valido');
});

test('i18n annidato: namespace assente nel riferimento viene segnalato', () => {
  const dir = nestedProject();
  assertWarns(dir, I18N, writeTo(dir, 'public/locales/en/extra.json', JSON.stringify({ a: '1' })), 'non esiste');
});
