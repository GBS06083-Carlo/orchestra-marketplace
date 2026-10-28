# Front-end Kit

Kit di sviluppo front-end per Claude Code: convenzioni, guardie automatiche, agenti e workflow riusabili su qualsiasi progetto.

Estratto da un workspace Angular multi-repo reale e generalizzato: tutto ciò che qui è parametrico era, nell'originale, hardcoded su un progetto solo.

## Installazione

```zsh
claude plugin marketplace add ~/Sites/frontend-kit
```

Poi, da dentro Claude Code: `/plugin install frontend-kit@frontend-kit`.

Nel progetto in cui vuoi usarlo, esegui la skill `/fe-kit-init`: rileva stack e convenzioni e genera `.claude/frontend-kit.json` e `CLAUDE.md`. Per un progetto nuovo da zero, `/fe-kit-new`.

## Configurazione

Tutto il kit legge `.claude/frontend-kit.json` nel progetto consumatore. Senza quel file gli hook usano i default (preset `angular-jest`, pnpm, Jest al 95%) e lo segnalano all'avvio della sessione.

| Campo | Cosa fa |
|---|---|
| `preset` | `angular-jest` o `angular-vitest`. Le regole specifiche del framework si attivano solo sui preset `angular*` |
| `packageManager` | il package manager consentito; gli altri vengono bloccati |
| `subprojects` | `["."]` per un repo singolo, l'elenco delle cartelle per un workspace multi-repo |
| `test.runner` | `jest` o `vitest`: decide quali API sono ammesse negli spec |
| `test.command`, `test.threshold`, `test.clearCache` | comando, soglia di coverage, comando di pulizia cache |
| `lint`, `build` | comandi usati dalla completion gate |
| `i18n.dir`, `i18n.reference` | cartella dei locale e locale di riferimento per la parità delle chiavi |
| `styles.varPrefix`, `styles.requireFallback` | prefisso dei token del design system; con `requireFallback` ogni `var()` deve avere un fallback |
| `docs.jsdoc`, `docs.generate`, `docs.dir` | regole e comandi di documentazione |
| `git.protectedBranches` | branch su cui commit e push vengono bloccati |
| `generated` | cartelle i cui file non vanno modificati a mano |
| `credentials` | file che non vanno letti, stampati né copiati |

## Cosa contiene

### Hook

Guardie automatiche, senza bisogno di invocare nulla.

| Evento | Hook | Cosa fa |
|---|---|---|
| SessionStart | `session-start` | stato git dei sottoprogetti e riepilogo della configurazione |
| PreToolUse Bash | `pre-bash-guard` | blocca il package manager sbagliato, i comandi distruttivi, i test concorrenti o in background, la lettura di credenziali |
| PreToolUse Bash | `pre-commit-reminder` | blocca commit e push su branch protetti e i commit con test non rilanciati; promemoria su i18n, spec, UI e JSDoc |
| PreToolUse file | `pre-file-guard` | blocca la modifica di file generati e la lettura di credenziali |
| PreToolUse Edit/Write | `pre-secret-guard` | blocca la scrittura di segreti (chiavi private, token, JWT, credenziali in costanti) |
| PostToolUse Edit/Write | `post-edit-lint` | segnala ternari, if senza graffe, API del runner sbagliato e, sui preset Angular, constructor injection, `allowSignalWrites`, `isDevMode()` in un helper |
| PostToolUse Edit/Write | `post-scss-lint` | segnala `var()` senza fallback e colori hex hardcoded |
| PostToolUse Edit/Write | `post-i18n-parity` | segnala chiavi mancanti o in più rispetto al locale di riferimento |
| Stop | `stop-test-reminder` | ricorda i test non rilanciati dopo l'ultima modifica |

### Agenti

`code-rules-reviewer` (revisione del diff, read-only), `spec-writer` (scrive e ripara test), `a11y-i18n-auditor` (WCAG 2.2 AA e parità i18n), `docs-keeper` (JSDoc e documentazione), `commit-preparer` (perimetro del commit e messaggio), `dependency-auditor` (versioni, vulnerabilità, matrice di compatibilità).

### Skill

`/testing-workflow`, `/completion-gate`, `/accessibility-check`, `/docs-update`, `/i18n-sync`, `/pre-pr`, più i generatori `/fe-kit-init` e `/fe-kit-new`.

## Sviluppo del kit

Gli hook hanno un harness senza dipendenze che li esegue con input finti su un progetto temporaneo:

```zsh
node plugins/frontend-kit/scripts/__tests__/run.js
```

Copre i tre scenari di configurazione (Angular+Jest, Angular+Vitest, non-Angular con npm) più il caso senza configurazione. Aggiungi un caso qui prima di cambiare un hook.

Validazione del manifest e del marketplace:

```zsh
claude plugin validate plugins/frontend-kit
claude plugin validate .
```
