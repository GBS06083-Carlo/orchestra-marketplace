# Supporto a React Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/frontend-kit:init` innesta il kit su un progetto React (16–19) con regole versionate, hook coerenti e `CLAUDE.md` senza residui Angular.

**Architecture:** il blocco Angular di `post-edit-lint.js` diventa una mappa `framework → regole di riga` in un modulo nuovo, `scripts/framework-rules.js`; React è una seconda voce. Il template `CLAUDE.md` perde le righe Angular, che passano nei preset del framework. Nessun adapter completo.

**Tech Stack:** Node (nessuna dipendenza), `node:test`, hook eseguiti come processi figli con JSON su stdin.

**Spec:** `docs/superpowers/specs/2026-12-03-react-support-design.md`

## Global Constraints

- Branch `feat/react-support`; un commit per task; **nessun** trailer `Co-Authored-By` né footer di attribuzione AI.
- Codice: graffe sempre dopo `if`/`else`; **nessun operatore ternario** (`??`, `||` o if/else); arrow con parentesi solo con più parametri o default (`x => x.id`, `(a, b) => a + b`); JSDoc su ogni funzione nuova o modificata (scopo, `@param`, `@returns`); nessun commento che narri il WHAT.
- Input esterni non verificati: `framework.name` viene dal file di config, quindi mai usato come chiave di un oggetto semplice.
- Test in `plugins/frontend-kit/scripts/__tests__/unit/`, `test('nome', ...)` con `node:test`; mai Jest/Jasmine. Helper: `project`, `writeTo`, `assertWarns`, `assertAllows` da `suite-helpers.js`.
- Soglia di coverage di `scripts/`: 95% (oggi misurato 100/99,5/99,6); un comando alla volta, mai in background.
- Messaggi del kit in italiano. React garantito da 16 a 19, **in TypeScript e in JavaScript**: il lint di `post-edit-lint.js` copre `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs` (non `.d.ts`). Template, agenti e skill non devono assumere TypeScript.
- Regole React: **solo fatti verificati sulla documentazione** (guida upgrade a React 19). Niente scelte di team.

## Review Focus

1. `framework.name` sconosciuto o ostile (`constructor`, `__proto__`, `toString`, `vue`, `none`): nessuna regola, nessuna eccezione → Task 1.
2. `framework.version` non dichiarata: le regole versionate restano attive (semantica di `atLeast`) → Task 2.
3. Regole che leggono stringhe (`import … 'react-dom/test-utils'`, `ref="x"`): la riga pulita le cancella, serve la riga originale → Task 2.
4. Riga di commento che cita un'API rimossa: nessun avviso → Task 2.
5. React 18 che usa `ReactDOM.render`: silenzio, non un falso positivo → Task 2.

---

### Task 1: Mappa di regole per framework, Angular invariato

**Files:**
- Create: `plugins/frontend-kit/scripts/framework-rules.js`
- Modify: `plugins/frontend-kit/scripts/lib.js:10-14` (`ANGULAR_SINCE` → `FRAMEWORK_SINCE`), `lib.js:561-571` (export)
- Modify: `plugins/frontend-kit/scripts/post-edit-lint.js:2,13,50-66`
- Test: `plugins/frontend-kit/scripts/__tests__/unit/framework-rules.test.js`

**Interfaces:**
- Produces in `lib.js`: `FRAMEWORK_SINCE = { angular: { controlFlow: 17, resource: 19, noAllowSignalWrites: 19 } }` (stessi valori di oggi). `ANGULAR_SINCE` sparisce (nessun altro modulo lo usa fuori da `post-edit-lint.js`).
- Produces in `framework-rules.js`: `applicableRules(cfg: object): LineRule[]` con `LineRule = { since: number|null, test: (line: string, raw: string) => boolean, message: string }`. `line` è la riga senza commenti e stringhe, `raw` quella originale. Ritorna le regole del framework di `cfg.framework?.name` il cui `since` è `null` o raggiunto da `atLeast(since, cfg)`; `[]` per un nome assente o sconosciuto.
- Consumes: `atLeast`, `FRAMEWORK_SINCE` da `./lib`.

- [ ] **Step 1: Scrivi i test (falliscono)** in `framework-rules.test.js`, con `EDIT = 'post-edit-lint.js'` e file `src/a.ts` scritto con `writeTo`:
  - `framework-rules: un nome di framework sconosciuto o ostile non attiva regole né lancia` — per `name` in `['vue', 'none', 'constructor', '__proto__', 'toString']`, config `{ framework: { name, version: 20 } }` e contenuto `constructor(private svc: Service) {}\n` → `assertAllows`.
  - `framework-rules: Angular conserva le tre regole` — `{ name: 'angular', version: 20 }` e contenuto `constructor(private svc: Service) {}` → `assertWarns` con `inject()`.
  - `framework-rules: applicableRules ritorna [] senza framework dichiarato` — `require('../../framework-rules').applicableRules({})` deepStrictEqual `[]`.
- [ ] **Step 2: Esegui** `node --test plugins/frontend-kit/scripts/__tests__/unit/framework-rules.test.js`. Atteso: FAIL (modulo mancante).
- [ ] **Step 3: Crea `applicableRules` in `framework-rules.js`.** Tabella `new Map([['angular', [...]]])` (un `Map`, non un oggetto, per il Review Focus 1). Le tre regole Angular portano lo stesso `test` e lo stesso testo di `post-edit-lint.js:50-66`: constructor injection (`since: null`), `allowSignalWrites` (`since: FRAMEWORK_SINCE.angular.noAllowSignalWrites`, messaggio `allowSignalWrites è vietato`), `isDevMode()` fuori da `if (isDevMode())` e dagli import (`since: null`).
- [ ] **Step 4: Rinomina in `lib.js`** `ANGULAR_SINCE` in `FRAMEWORK_SINCE = { angular: {...} }`, aggiorna l'export; `isAngular` resta (usata da `testCommandPattern`).
- [ ] **Step 5: In `post-edit-lint.js`** calcola `const rules = applicableRules(cfg)` una volta e sostituisci il blocco `if (angular) {...}` con un ciclo che per ogni regola applica `at(rule.message)` se `rule.test(line, raw)`. Togli gli import e la costante `angular` ormai inutilizzati.
- [ ] **Step 6: Esegui** il file nuovo più `lint-hooks.test.js` e `gaps.test.js`. Atteso: tutti PASS (comportamento Angular invariato).
- [ ] **Step 7: Commit** `refactor: regole di riga per framework in una mappa`.

### Task 2: Regole React versionate

**Files:**
- Modify: `plugins/frontend-kit/scripts/framework-rules.js`, `plugins/frontend-kit/scripts/lib.js` (voce `react`)
- Test: `plugins/frontend-kit/scripts/__tests__/unit/framework-rules.test.js`

**Interfaces:**
- Consumes: `applicableRules`, `LineRule` (Task 1).
- Produces: `FRAMEWORK_SINCE.react = { removedApis: 19 }` e la voce `react` della mappa, con cinque regole tutte `since: FRAMEWORK_SINCE.react.removedApis`. Helper interno `isCommentLine(raw: string): boolean` (vero per righe che iniziano con `//`, `/*` o `*`).

Le cinque regole (verificate sulla guida upgrade a React 19):

| Su | Riconosce | Messaggio contiene |
|---|---|---|
| riga pulita | `ReactDOM.render(`, `ReactDOM.hydrate(`, `ReactDOM.unmountComponentAtNode(`, `ReactDOM.findDOMNode(`, e `unmountComponentAtNode(`/`findDOMNode(` nudi | `createRoot` |
| riga pulita | `propTypes =` (anche `static propTypes =`) | `propTypes` e `TypeScript` |
| riga pulita | `childContextTypes`, `contextTypes`, `getChildContext`, `createFactory` | `createContext` |
| riga originale, non commento | `ref="…"`/`ref='…'` dentro un tag JSX; riga pulita: `this.refs.` | `ref callback` |
| riga originale, solo `import`/`require` | modulo `react-dom/test-utils` o `react-test-renderer/shallow` | `act` e `react` |

`defaultProps` e `forwardRef` **non** si lintano: il primo è legittimo sulle classi, il secondo è ancora valido (rimozione solo annunciata). Compaiono solo in `presets/react/rules.md` (Task 3).

- [ ] **Step 1: Scrivi i test (falliscono)**, config `{ framework: { name: 'react', version: 19 } }`, file `src/a.tsx`. Per ogni riga della tabella un caso `assertWarns`; in più:
  - `framework-rules: React 18 non segnala API rimosse in 19` — `ReactDOM.render(<App />, el);` con `version: 18` → `assertAllows` (Review Focus 5).
  - `framework-rules: React senza versione dichiarata segnala le API rimosse` — `version: null`, stessa riga → `assertWarns` (Review Focus 2).
  - `framework-rules: un commento che cita l'API rimossa non segnala` — `// import x from 'react-dom/test-utils';` e `// ReactDOM.render(` → `assertAllows` (Review Focus 3 e 4).
  - `framework-rules: forme valide non segnalano` — `root.render(<App />);`, `<input ref={inputRef} />`, `const s = "ReactDOM.render(";`, `import { act } from 'react';` → `assertAllows`.
  - `framework-rules: React non attiva le regole Angular` — `constructor(private svc: Service) {}` → `assertAllows`.
- [ ] **Step 2: Esegui** il file di test. Atteso: FAIL sui nuovi casi.
- [ ] **Step 3: Aggiungi** `FRAMEWORK_SINCE.react` in `lib.js` e la voce `react` in `framework-rules.js` con le cinque regole e `isCommentLine`.
- [ ] **Step 4: Esegui** il file di test. Atteso: PASS.
- [ ] **Step 5: Commit** `feat: regole React versionate nel lint post-modifica`.

### Task 3: Preset React

**Files:**
- Create: `plugins/frontend-kit/presets/react/frontend-kit.json`, `plugins/frontend-kit/presets/react/rules.md`
- Test: `plugins/frontend-kit/scripts/__tests__/unit/presets.test.js`

**Interfaces:**
- Consumes: `REQUIRED_KEYS` da `lib.js` (chiavi con punto, es. `framework.name`).
- Produces: `presets/react/frontend-kit.json` con la stessa forma di `presets/angular/frontend-kit.json`; `framework.name` è `"react"`, `framework.version` `null`, `i18n.dir` `null`, `generated` `["dist", "coverage", "node_modules", "build"]`. `rules.md` nello stesso formato di `presets/angular/rules.md` (intestazione che spiega l'uso, sezioni «Da React N»).

- [ ] **Step 1: Scrivi i test (falliscono)** in `presets.test.js`:
  - `presets: ogni chiave richiesta è presente in angular e react` — per `framework` in `['angular', 'react']` e ogni chiave di `REQUIRED_KEYS`, il percorso a punti nel JSON del preset non è `undefined`.
  - `presets: react dichiara il proprio framework` — `framework.name === 'react'`.
- [ ] **Step 2: Esegui** `node --test …/presets.test.js`. Atteso: FAIL (file mancante).
- [ ] **Step 3: Crea `frontend-kit.json`** copiando la forma di quello Angular con i valori sopra.
- [ ] **Step 4: Scrivi `rules.md`** con **solo** questi fatti, ciascuno sotto la soglia indicata: *Da 18*: `createRoot`/`hydrateRoot` da `react-dom/client` al posto di `ReactDOM.render`/`hydrate`. *Da 19*: rimossi `propTypes` (ignorato), `defaultProps` sui componenti funzione (parametri di default; le classi lo supportano ancora), `ReactDOM.render`/`hydrate`/`unmountComponentAtNode`/`findDOMNode`, ref di tipo stringa, Legacy Context, `createFactory`, `react-dom/test-utils` salvo `act`; `act` si importa da `react`; `ref` è una prop normale, quindi `forwardRef` non serve ai nuovi componenti funzione (non ancora rimosso); `<Context value>` al posto di `<Context.Provider>`; `useActionState` al posto di `useFormState`. Una nota in testa: questo file **non contiene scelte di team**; per un progetto React 16 o 17 si includono solo le voci senza soglia (nessuna) e quelle che la major raggiunge.
- [ ] **Step 5: Esegui** il test. Atteso: PASS.
- [ ] **Step 6: Commit** `feat: preset React con regole versionate`.

### Task 4: Template `CLAUDE.md` senza Angular fisso

**Files:**
- Modify: `plugins/frontend-kit/presets/CLAUDE.md.template` (riga «Niente template inline…», righe Testing «File», «Setup», «HTTP», e la parte `fakeAsync` della riga «Preferisci `async`/`await`»)
- Create: `plugins/frontend-kit/presets/angular/testing.md`, `plugins/frontend-kit/presets/react/testing.md`
- Test: `plugins/frontend-kit/scripts/__tests__/unit/presets.test.js`

**Interfaces:**
- Produces: segnaposto `{{TESTING_FRAMEWORK_RULES}}` nella sezione Testing del template, al posto delle tre righe Angular; contenuto da `presets/<framework>/testing.md`. La riga sui template inline esce dal template (esiste già in `presets/angular/rules.md`, sezione «Sempre»). La riga residua diventa «Preferisci `async`/`await`. `console.log` con parsimonia.» e la frase su `fakeAsync` passa in `angular/testing.md`.
- `angular/testing.md`: le tre righe tolte, **testualmente** (File `.spec.ts`, Setup `TestBed`, HTTP `HttpTestingController`) più «Preferisci `async`/`await` a `fakeAsync`».
- `react/testing.md`: solo fatti e regole derivate dal progetto — file di test accanto al sorgente con il suffisso già in uso (`.test.tsx` o `.spec.tsx`); usa gli strumenti di test già presenti nel progetto senza introdurne di nuovi; *Da React 19*: `react-test-renderer` è deprecato e `act` si importa da `react`.

- [ ] **Step 1: Scrivi i test (falliscono)**:
  - `presets: il template non cita API Angular` — `CLAUDE.md.template` non contiene `TestBed`, `HttpTestingController`, `fakeAsync`.
  - `presets: il testing Angular conserva le regole spostate` — `angular/testing.md` contiene `TestBed.configureTestingModule` e `HttpTestingController`.
  - `presets: il testing React non cita Angular` — `react/testing.md` non contiene `TestBed`, `Angular`.
  - `presets: il template dichiara il segnaposto del testing` — contiene `{{TESTING_FRAMEWORK_RULES}}`.
- [ ] **Step 2: Esegui** `presets.test.js`. Atteso: FAIL.
- [ ] **Step 3: Applica** le modifiche al template e crea i due `testing.md`.
- [ ] **Step 4: Esegui** `presets.test.js`. Atteso: PASS.
- [ ] **Step 5: Commit** `refactor: sezione Testing del template per framework`.

### Task 5: `init` riconosce React

**Files:**
- Modify: `plugins/frontend-kit/skills/init/SKILL.md` (passo 1 «Design system» e «i18n», passo 2, passo 3, passo 4)
- Modify: `plugins/frontend-kit/presets/angular/rules.md:14-16` (la nota «Per un progetto non-Angular…» non deve più suggerire di togliere sempre la sezione)
- Test: `plugins/frontend-kit/scripts/__tests__/unit/presets.test.js`

**Interfaces:** nessuna funzione. Il testo di `SKILL.md` deve dire, in modo eseguibile da chi legge:
- **Passo 2:** il preset è `presets/<framework>/`; per React `{{FRAMEWORK_SECTION}}` viene da `presets/react/rules.md`, con le sole voci raggiunte dalla major (senza intestazioni di soglia); `{{TESTING_FRAMEWORK_RULES}}` da `presets/<framework>/testing.md`, rimosso con la revisione delle regole di Testing per uno stack senza preset.
- **Design system:** nessuna voce nuova di rilevamento. Se tra le dipendenze c'è `@fabrick/react-component-library`, resta **DS unico** (regola esistente) ma `{{DESIGN_SYSTEM_SECTION}}` usa la dicitura React: componenti `Fbk*` importati dal wrapper (non i tag `<fbk-*>`), eventi custom come prop `onXxx` in camelCase, fogli di stile `icons`, `fonts`, `variables` più il foglio comune caricati da `@fabrick/component-library/lib/` — il README del wrapper lo chiama `style.css`, il preset DS unico `component-library.css`: verifica quale esiste nel `node_modules` del progetto e non indovinare.
- **i18n, domanda 7:** la domanda `@angular/localize` o runtime vale solo per Angular; per React la libreria si rileva dal `package.json` (per esempio `react-i18next`, `i18next`) ed è un valore letto, mai chiesto.
- **Passo 3, scelte di team React:** stato condiviso, caricamento dati, mock HTTP, stile dei componenti: se il `package.json` o il codice le dichiarano già, riportale in `{{ARCHITECTURE}}` come lette; altrimenti chiedi al team e trascrivi la risposta; se non ne ha, non scrivere regole.

- [ ] **Step 1: Scrivi il test (fallisce)** in `presets.test.js`: `init: la skill documenta il segnaposto del testing e il wrapper React` — `skills/init/SKILL.md` contiene `{{TESTING_FRAMEWORK_RULES}}` e `@fabrick/react-component-library`.
- [ ] **Step 2: Esegui** `presets.test.js`. Atteso: FAIL.
- [ ] **Step 3: Modifica** `SKILL.md` e la nota in `angular/rules.md` come sopra.
- [ ] **Step 4: Esegui** `presets.test.js`. Atteso: PASS.
- [ ] **Step 5: Commit** `feat: init riconosce React, wrapper del DS unico e testing per framework`.

### Task 6: Messaggi, accessibilità e README

**Files:**
- Modify: `plugins/frontend-kit/scripts/doctor.js:49`, `plugins/frontend-kit/skills/accessibility-check/SKILL.md:13`, `plugins/frontend-kit/agents/a11y-i18n-auditor.md:16`, `README.md` (righe 78 e 160)
- Test: il test esistente che copre il ramo «`framework.version` non dichiarata» di `doctor.js` (trovalo con `grep -rn "non dichiarata" plugins/frontend-kit/scripts/__tests__`; la coverage è al 100%, quindi esiste)

**Interfaces:** nessuna.
- `doctor.js`: l'esempio diventa neutro: «es. in Angular `allowSignalWrites`, rimosso nella 19; in React `propTypes`, ignorato dalla 19».
- Accessibilità: una riga in skill e agente che per React chiede di controllare anche JSX (`htmlFor` al posto di `for`, attributi `aria-*`, `alt`), senza nuovi strumenti.
- README: riga 78 cita anche le regole React; il paragrafo «I preset coprono solo Angular» dice che i preset sono Angular e React, che `new` non ha scaffold React, e che aggiungere un framework significa una voce in `framework-rules.js` oltre al preset (la frase «non richiede toccare il codice» non è più vera).

- [ ] **Step 1: Estendi il test esistente** del ramo `doctor.js`: l'output contiene `propTypes`. Esegui il file: Atteso FAIL.
- [ ] **Step 2: Modifica** `doctor.js`, le due righe di accessibilità e il README.
- [ ] **Step 3: Esegui** il test del doctor. Atteso: PASS.
- [ ] **Step 4: Commit** `docs: messaggio del doctor, accessibilità JSX e README per React`.

### Task 6b: JavaScript e TypeScript allo stesso titolo

**Files:**
- Modify: `plugins/frontend-kit/scripts/post-edit-lint.js:8` (filtro), `plugins/frontend-kit/presets/CLAUDE.md.template` (righe `any`, «Membri privati», «TypeScript» nel Workflow), `plugins/frontend-kit/presets/angular/testing.md` (riceve «Membri privati»), `plugins/frontend-kit/skills/init/SKILL.md` (riga di rilevamento «Linguaggio»), `plugins/frontend-kit/agents/spec-writer.md`, `plugins/frontend-kit/agents/code-rules-reviewer.md`, `plugins/frontend-kit/skills/completion-gate/SKILL.md:29`
- Test: `scripts/__tests__/unit/framework-rules.test.js`, `scripts/__tests__/unit/presets.test.js`

**Interfaces:** nessuna funzione nuova. Filtro: `/\.(?:ts|tsx|js|jsx|mjs|cjs)$/` e non `.d.ts`.

- [ ] **Step 1: Test (falliscono):** `post-edit: un file .jsx e uno .js sono controllati` (ternario in `src/a.jsx` e `src/b.js` → `assertWarns` `ternario`); `post-edit: un .d.ts resta escluso` (→ `assertAllows`); `post-edit: React in JavaScript segnala ReactDOM.render` (`src/index.js`, `version: 19`); `presets: il template non assume TypeScript nel testing` (non contiene `as any`); `presets: init documenta il rilevamento del linguaggio` (`SKILL.md` contiene `tsconfig.json`).
- [ ] **Step 2: Esegui** i due file. Atteso: FAIL.
- [ ] **Step 3: Applica:** filtro; nel template sposta «Membri privati» in `angular/testing.md`; riga `any` e «TypeScript» del Workflow restano, ma `init` le rimuove se manca `tsconfig.json`; `spec-writer` usa il suffisso di test già in uso invece di `.spec.ts`; `code-rules-reviewer` e `completion-gate` condizionano `any`/errori TypeScript alla presenza di TypeScript.
- [ ] **Step 4: Esegui** i due file. Atteso: PASS.
- [ ] **Step 5: Commit** `feat: il kit supporta JavaScript oltre a TypeScript`.

### Task 6c: Parità completa con Angular (ampliamento richiesto dall'utente)

Il supporto a React non si ferma a lint e preset: ogni funzione del kit che esiste per Angular deve funzionare su React, nel limite del fattibile. Fatto in questo ordine, sempre test prima:

- `pre-commit-reminder`: `.tsx`/`.jsx` contano come UI toccata.
- `post-i18n-parity`: layout `locales/<lingua>/<namespace>.json` (predefinito di i18next), con confronto per namespace; il layout piatto resta invariato.
- `presets/react/` (`frontend-kit.json`, `rules.md`, `testing.md`), `presets/angular/testing.md`, `ds-unico.json` con la sezione `react` (wrapper del DS unico).
- `skills/init` (rilevamento di linguaggio, React, runner in `vite.config.ts`, regola i18n senza pipe, scelte di team chieste), `skills/new` (framework chiesto per la prima volta; scaffold Vite, Vitest, jsdom, Testing Library, ESLint con `react-hooks` e `jsx-a11y`, DS unico tramite wrapper).
- `agents/a11y-i18n-auditor`, `skills/accessibility-check`, `skills/i18n-sync`, `agents/spec-writer`, `agents/code-rules-reviewer`, `skills/completion-gate`, `skills/pre-pr`: parti JSX e React, gated da `framework.name`.
- Limiti dichiarati: nessun generatore di documentazione di default su React; Next.js solo tramite `init`, come `react`; scaffold `new` solo per React 18 e 19; DLS solo Angular.

### Task 7: Verifica finale

- [ ] **Step 1:** `node plugins/frontend-kit/scripts/__tests__/coverage.js` dalla radice, timeout 10 minuti. Atteso: exit 0, `fail 0`, soglie ≥ 95.
- [ ] **Step 2:** `claude plugin validate plugins/frontend-kit` e `claude plugin validate plugins/kit-status`. Atteso: `Validation passed` per entrambi.
- [ ] **Step 3:** `git diff develop --stat` e ispeziona che contenga solo i file di questo piano.

Fuori dal piano (flusso già in uso): merge locale del branch su `develop`, bump **minor** come commit a parte (c'è un `feat`), PR verso `main`, tag.
