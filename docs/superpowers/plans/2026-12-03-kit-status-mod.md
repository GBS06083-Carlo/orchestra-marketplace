# Kit-status mod Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mostrare in status line e in una banda sopra il prompt l'ultimo esito dei test e lo stato degli strumenti del kit, con un nuovo plugin `kit-status` e un hook del kit che registra l'esito.

**Architecture:** Un hook `PostToolUse`/`PostToolUseFailure` su `Bash` in `frontend-kit` scrive un JSON di stato per progetto; il mod `kit-status` lo legge insieme a `~/.cache/frontend-kit/toolchain.json` e a `git status`, e li riassume con una funzione pura. Il mod non calcola nulla che il kit già calcola.

**Tech Stack:** Node CommonJS + `node:test` (kit); TypeScript/TSX con l'API dei mod di Claude Code, provato con `claude plugin test` (mod).

**Spec:** `docs/superpowers/specs/2026-12-03-kit-status-mod-design.md`

## Global Constraints

- Il kit non ha dipendenze né package manager; test in `plugins/frontend-kit/scripts/__tests__/unit/*.test.js`, ogni caso un `test('nome', ...)`; hook eseguiti come processi figli con JSON su stdin (`hooks-helpers.js`).
- Soglia di coverage del kit ≥ 95% (branches, functions, lines) su macOS/Linux, misurata con `node plugins/frontend-kit/scripts/__tests__/coverage.js`.
- Regole di codice: graffe sempre, niente ternari (`??` e `||` per i default), arrow function con parentesi solo se più parametri o default, JSDoc sui metodi nuovi o modificati, commenti solo per il WHY, `JSON.parse` sempre in try/catch, input da file non verificati.
- Un comando alla volta; mai test concorrenti, mai in background.
- Git: branch dedicato `feature/kit-status-mod` da `develop`, merge locale su develop, PR verso main; nessun trailer `Co-Authored-By` né footer di attribuzione AI (regola del progetto, prevale sul default); ispeziona il diff staged e unstaged prima di ogni commit (`.gitignore` risulta già modificato e non è di questo task: non metterlo in stage).
- v1 solo macOS/Linux. Il mod non lancia test, non esegue riparazioni, non interroga la rete.
- Stati della status line (testo esatto): `test —`, `test ✓`, `test ✓ cov 100% (≥95)`, `test ✗`, `test ? (da rieseguire)`, `kit —`, `kit ✓`, `kit ⚠`; forma `branch · N modificati · test … · kit …`.
- Il file di stato è `.claude/frontend-kit-last-test.json` nel progetto, ignorato da git; `toolchain.json` è per utente.

## Review Focus

1. File di stato o `toolchain.json` con JSON non valido, vuoto o di tipo sbagliato: il mod mostra `—`, nessuna eccezione. (Task 4)
2. Esito parziale (argomenti extra al comando di test): mai `✓`. (Task 2)
3. Progetto fuori da un repository git, o `git` che fallisce: niente conteggio e niente "vecchio", la riga resta leggibile. (Task 4)
4. File modificato ed eliminato dopo l'esito (`stat` fallisce): ignorato, non rende vecchio l'esito. (Task 4)
5. Comando con prefisso `rtk` o con `cd dir &&` davanti: riconosciuto come test. (Task 2)

---

### Task 0: Spike di verifica (nessun codice di prodotto)

**Files:**
- Modify: `docs/superpowers/specs/2026-12-03-kit-status-mod-design.md` (sezione "Cosa resta al costruttore": scrivi gli esiti)

**Interfaces:**
- Produces: tre fatti che i task 2 e 4 assumono. Se uno è falso, ferma e riporta all'utente prima di proseguire.

- [ ] **Step 1: Crea il branch** `git checkout -b feature/kit-status-mod develop`.
- [ ] **Step 2: Verifica il payload dei hook.** Con un hook usa-e-getta (fuori dal repo, es. in `/tmp`) che scrive stdin su file, lancia un comando Bash che riesce e uno che fallisce; registra quali eventi arrivano (`PostToolUse`, `PostToolUseFailure`) e quali campi portano esito e output.
- [ ] **Step 3: Verifica l'API del mod.** In `types/claude-code.d.ts` della skill `plugin-authoring` conferma: `$.fs.stat` restituisce la data di modifica; `$.fs`/`$.process` raggiungono `~/.cache` e il progetto; esiste un evento che scatta a fine turno e dopo una tool call; `register.tsx` può importare un file fratello (`./model`). Se i file fratelli non sono ammessi, il modello puro del Task 4 va in `register.tsx` e si esporta da lì per il test.
- [ ] **Step 4: Annota gli esiti** nella spec e committa: `git add docs/superpowers && git commit -m "docs: esiti dello spike e progetto kit-status"`.

### Task 1: Riconoscimento del comando di test condiviso

**Files:**
- Modify: `plugins/frontend-kit/scripts/lib.js` (estrai da `pendingTests`, righe ~420-437)
- Test: `plugins/frontend-kit/scripts/__tests__/unit/lib.test.js`

**Interfaces:**
- Produces in `lib.js` (esportate):
  - `testCommandPattern(cfg: object): RegExp | null` — la regex oggi costruita dentro `pendingTests`; `null` se il kit non sa riconoscere un test (nessun `runner` né coppia package manager + comando).
  - `normalizeTestCommand(command: string): string` — toglie un prefisso `rtk ` e un `cd <percorso> && ` iniziali, spazi in eccesso ai bordi.

- [ ] **Step 1: Scrivi i test falliti** in `lib.test.js`: `testCommandPattern riconosce pnpm test e vitest`, `testCommandPattern ritorna null senza runner né comando`, `normalizeTestCommand toglie rtk e cd`, `normalizeTestCommand lascia invariato un comando semplice`.
- [ ] **Step 2: Lancia** `node --test plugins/frontend-kit/scripts/__tests__/unit/lib.test.js` — atteso FAIL (funzioni non definite).
- [ ] **Step 3: Implementa** le due funzioni con JSDoc in `lib.js` e fai usare `testCommandPattern` a `pendingTests` (stesso comportamento, nessuna regex duplicata); esportale.
- [ ] **Step 4: Lancia la suite del kit** `node plugins/frontend-kit/scripts/__tests__/coverage.js` — atteso exit 0, nessun test esistente rotto.
- [ ] **Step 5: Commit** (`refactor: estrae il riconoscimento del comando di test`).

### Task 2: Hook che registra l'esito dei test

**Files:**
- Create: `plugins/frontend-kit/scripts/record-test-result.js`
- Modify: `plugins/frontend-kit/hooks/hooks.json` (nuovi blocchi `PostToolUse` con matcher `Bash` e, se lo spike lo richiede, `PostToolUseFailure`)
- Modify: `plugins/frontend-kit/scripts/lib.js` (esporta `TEST_STATE_FILE = '.claude/frontend-kit-last-test.json'`)
- Test: `plugins/frontend-kit/scripts/__tests__/unit/record-test-result.test.js`

**Interfaces:**
- Consumes: `testCommandPattern`, `normalizeTestCommand`, `config`, `readInput`, `exitUnlessConfigured`, `projectDir` (lib.js).
- Produces: il file `TEST_STATE_FILE` nel progetto, JSON `{ at: number (ms), passed: boolean, partial: boolean, command: string, coverage?: { lines, branches, functions }, threshold?: number }`. Task 3 aggiunge `coverage`; il mod (Task 4) lo legge.

- [ ] **Step 1: Test falliti** (hook come processo figlio con stdin JSON): `scrive passed true per un comando di test riuscito`, `scrive passed false per un comando fallito`, `segna partial con argomenti in più`, `riconosce il prefisso rtk`, `riconosce cd dir && comando`, `ignora un comando che non è un test`, `non scrive nulla senza config del kit`, `non scrive se l'input non è JSON valido`.
- [ ] **Step 2: Lancia** il file di test — atteso FAIL.
- [ ] **Step 3: Implementa** `record-test-result.js`: legge l'input, estrae comando ed esito secondo quanto trovato nello spike, scrive il JSON; `partial` quando `normalizeTestCommand(command) !== config.test.command`. Su input mancante o non valido esce senza scrivere. Registra i blocchi in `hooks.json` con timeout 5.
- [ ] **Step 4: Lancia** il file di test — atteso PASS.
- [ ] **Step 5: Aggiungi** `.claude/frontend-kit-last-test.json` al `.gitignore` di questo repo e individua dove `init` e `new` scrivono il `.gitignore` dei progetti (`grep -rn "gitignore" plugins/frontend-kit/skills plugins/frontend-kit/presets`) aggiungendo la stessa riga con un test; se non scrivono nulla, annotalo nella PR invece di inventare un meccanismo.
- [ ] **Step 6: Commit**.

### Task 3: Coverage in lcov per il runner `node`

**Files:**
- Modify: `plugins/frontend-kit/scripts/__tests__/coverage.js` (secondo reporter `lcov` su file, oltre all'output a video)
- Modify: `plugins/frontend-kit/scripts/record-test-result.js` (legge l'lcov)
- Modify: `plugins/frontend-kit/scripts/lib.js` (esporta `parseLcov`)
- Test: `unit/lib.test.js`, `unit/record-test-result.test.js`

**Interfaces:**
- Produces: `parseLcov(text: string): { lines: number, branches: number, functions: number } | null` — percentuali con una cifra decimale, somma dei record `LF/LH`, `BRF/BRH`, `FNF/FNH`; `null` se il testo non ha record o i totali sono zero. Il file lcov va in `.claude/frontend-kit-last-test.lcov` (ignorato da git, riga aggiunta come nel Task 2). `threshold` nello stato viene da `config.test.threshold`.

- [ ] **Step 1: Test falliti**: `parseLcov somma più file`, `parseLcov ritorna null su testo vuoto`, `parseLcov ritorna null con totali a zero`, e in `record-test-result.test.js` `scrive coverage quando l'lcov è più recente dell'inizio del comando`, `omette coverage se l'lcov è assente o vecchio`.
- [ ] **Step 2: Lancia** — atteso FAIL.
- [ ] **Step 3: Implementa** `parseLcov`; in `coverage.js` aggiungi `--test-reporter=spec --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=<file>` (verifica che l'output a video resti identico); nell'hook leggi l'lcov solo se la sua data è successiva a quella del comando.
- [ ] **Step 4: Lancia** `node plugins/frontend-kit/scripts/__tests__/coverage.js` — atteso exit 0, soglia ≥ 95% rispettata, e il file lcov esiste dopo la corsa.
- [ ] **Step 5: Commit**.

### Task 4: Mod — modello puro e lettura delle sorgenti

**Files:**
- Create: `plugins/kit-status/.claude-plugin/plugin.json` (`name: "kit-status"`, `version: "0.1.0"`, `types: "./types/index.d.ts"` se serve stato)
- Create: `plugins/kit-status/hooks/hooks.json` (`{ "modules": ["./register.tsx"] }`)
- Create: `plugins/kit-status/hooks/model.ts`, `plugins/kit-status/hooks/model.test.ts`

**Interfaces:**
- Produces in `model.ts`:
  - `type TestState = { at: number, passed: boolean, partial: boolean, command: string, coverage?: { lines: number, branches: number, functions: number }, threshold?: number }`
  - `type ToolRow = { level: 'ok' | 'missing' | 'outdated' | 'unknown', what: string, detail?: string, fix: string | null }`
  - `parseTestState(text: string): TestState | null` e `parseToolRows(text: string): ToolRow[]` — JSON non valido o di forma sbagliata danno `null` / `[]`.
  - `summarize(input: { branch: string | null, modified: { path: string, mtime: number | null }[] | null, test: TestState | null, rows: ToolRow[] }): { line: string, banner: { text: string, fix: string } | null }` — `line` nella forma di Global Constraints; vecchio quando un `mtime` è maggiore di `test.at` (i `null` si ignorano); sotto soglia quando una delle tre percentuali è minore di `threshold`; `⚠` per righe `missing` o `outdated`; banda se `⚠`, `✗` o sotto soglia, con il `fix` della prima riga da sistemare e un contatore delle altre.

- [ ] **Step 1: Test falliti** (`claude plugin test plugins/kit-status`): un test per riga della tabella "Stati e degrado" della spec; più `parseTestState rifiuta JSON non valido`, `parseToolRows rifiuta un oggetto al posto dell'array`, `summarize senza git non conta e non dichiara vecchio`, `summarize ignora un mtime null`, `partial non è mai ✓`, `banda con contatore per più righe da sistemare`.
- [ ] **Step 2: Lancia** `claude plugin test plugins/kit-status` — atteso FAIL.
- [ ] **Step 3: Implementa** `model.ts` con JSDoc; nessuna dipendenza dall'API `$`.
- [ ] **Step 4: Lancia** `claude plugin test plugins/kit-status` — atteso PASS.
- [ ] **Step 5: Commit**.

### Task 5: Mod — collegamento a status line e banda

**Files:**
- Create: `plugins/kit-status/hooks/register.tsx`, `plugins/kit-status/hooks/register.test.tsx`

**Interfaces:**
- Consumes: `parseTestState`, `parseToolRows`, `summarize` (Task 4).
- Produces: `export const register: Register` che a `session.start`, a fine turno e dopo ogni tool call legge `.claude/frontend-kit-last-test.json`, `~/.cache/frontend-kit/toolchain.json`, `git branch --show-current` e `git status --porcelain` (con `$.fs`/`$.process`, mtime con `$.fs.stat`), chiama `summarize`, imposta `$.ui.status(line)` e disegna la banda con un `ui.render` su `{ component: 'AbovePrompt' }` (`next(e)` quando `banner` è `null`).

- [ ] **Step 1: Test falliti** nello stile di `examples/band.tsx`/`pane.test.tsx`: `la status line riporta lo stato calcolato`, `la banda compare con un test fallito`, `la banda non compare con tutto a posto`, `un errore di lettura non lancia`.
- [ ] **Step 2: Lancia** — atteso FAIL.
- [ ] **Step 3: Implementa** `register.tsx`; ogni lettura in try/catch che degrada a `null`.
- [ ] **Step 4: Lancia** `claude plugin test plugins/kit-status` e `claude plugin validate plugins/kit-status` — atteso PASS e nessun errore; poi `tsc -p plugins/kit-status` se i tipi sono posati.
- [ ] **Step 5: Commit**.

### Task 6: Registrazione, documentazione e chiusura

**Files:**
- Modify: `marketplace.json` (secondo plugin `kit-status`, `source: ./plugins/kit-status`, categoria `development`)
- Modify: `CLAUDE.md` (righe Test e Build: aggiungi `claude plugin test plugins/kit-status` e `claude plugin validate plugins/kit-status`; ricorda che il mod è fuori dalla soglia di coverage di `scripts/`)
- Modify: `README.md` (una sezione breve: cosa mostra il mod e come installarlo)
- Modify: `.claude/frontend-kit.json` (`build` coerente con `CLAUDE.md`)

- [ ] **Step 1:** Aggiorna i quattro file; per versione e bump segui il flusso di `ec68113` (`git show ec68113 --stat`) senza inventare un percorso diverso.
- [ ] **Step 2:** Lancia in sequenza `claude plugin validate plugins/frontend-kit`, `claude plugin validate plugins/kit-status`, `claude plugin test plugins/kit-status`, `node plugins/frontend-kit/scripts/__tests__/coverage.js` — attesi tutti exit 0.
- [ ] **Step 3:** `/frontend-kit:completion-gate` e `/frontend-kit:pre-pr`; correggi e rilancia finché passano.
- [ ] **Step 4: Commit**, poi merge locale su `develop` e PR verso `main` secondo il flusso del progetto.
