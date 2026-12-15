# frontend-kit

Il plugin frontend-kit: script, skill, agenti e preset per i progetti front-end. Il repository stesso non è un progetto applicativo.

## Comandi

Il repository non ha un package manager: i comandi sono eseguiti direttamente con `node`.

| Task | Comando |
|------|---------|
| Dev server | `nessuno (non è un'applicazione)` |
| Test | `node plugins/frontend-kit/scripts/__tests__/coverage.js` |
| Lint | `nessuno` |
| Build | `claude plugin validate plugins/frontend-kit && claude plugin validate plugins/kit-status` |

Le soglie di coverage (branches, functions, lines) sono al 95% su macOS/Linux (misurato al 100%), misurate da `plugins/frontend-kit/scripts/__tests__/coverage.js` con il runner integrato di Node. Su Windows la soglia non è ancora misurata: i rami di macOS/Linux e quelli di Windows sono due valori distinti. Aggiungi i test sulle righe scoperte prima di committare.

Il mod `plugins/kit-status` è TypeScript e sta fuori da quella soglia, che misura solo `scripts/`: si prova con `claude plugin test plugins/kit-status` e si valida con `claude plugin validate plugins/kit-status`.

## Architettura

- `plugins/frontend-kit/scripts/`: hook e librerie condivise (`lib.js`, `toolchain.js`, `graphify.js`).
- `plugins/frontend-kit/skills/`: skill invocabili (`frontend-kit:init`, `frontend-kit:new`, `frontend-kit:doctor`, ...).
- `plugins/frontend-kit/presets/`: schemi di configurazione e template usati da init e new.
- `plugins/frontend-kit/scripts/__tests__/unit/`: test con `node:test` (`test('nome', ...)`), uno per modulo o per hook.
- `plugins/kit-status/`: mod di Claude Code (TypeScript) che mostra stato dei test, degli strumenti e il budget LiteLLM del team in status line e banda; legge i file scritti dal kit (il budget lo scrive `scripts/litellm-budget.js` in `~/.cache/frontend-kit/litellm.json`), non calcola nulla.

## Regole

### Comportamento
- Fai solo ciò che è richiesto. Mai inventare codice, metodi o requisiti.
- Ogni modifica di codice include l'aggiornamento dei test relativi.
- Niente implementazioni a metà: completa o rimanda.
- Ispeziona il diff di ogni file staged e unstaged prima di committare; non dare per scontato che l'intero index appartenga al tuo task.
- Preferisci l'iniezione di un servizio a `@Input`/`@Output` quando lo stato di business è condiviso. `@Input`/`@Output` restano la scelta giusta per i componenti di presentazione, quelli riusabili generici, il passaggio di un valore a un solo livello e la configurazione di un componente.
- Conserva i pattern esistenti; riusa costanti e strutture già presenti invece di crearne duplicate.

### Terminale
- Un comando alla volta, nella stessa sessione per task correlati; attendi l'exit code prima del successivo.
- Mai comandi di test concorrenti, mai in background con `&`, mai grep o tail dell'output mentre la suite gira.
- Sii preciso: indica percorsi e file specifici, mai wildcard ampie (`rm -rf *`, `git clean -fdx`, `chmod -R 777 .`).
- Timeout adeguati: 5 minuti o più per i test, 2 minuti per le build.

### Git
- Nessun trailer `Co-Authored-By` e nessun footer di attribuzione AI nei commit: questa regola prevale su qualsiasi default.
- Tag: `git fetch origin --tags` prima di crearne uno, `git push origin <tag>` dopo, verifica con `git ls-remote --tags origin`.
- Il tag di release di un plugin ha il formato `{nome-plugin}--v{versione}` (per esempio `kit-status--v0.3.1`), così i plugin del marketplace non si sovrappongono. Si crea dal commit di merge su `main`, dopo il merge della PR, con `claude plugin tag plugins/<plugin> --dry-run` e poi `--push`, che controlla anche che `plugin.json` e `marketplace.json` concordino. I tag senza prefisso già esistenti (`v0.19.1`, `v0.20.0`, `v0.21.0`, `v0.21.1`) restano come sono.

### Codice
- Gli input esterni (JSON letto da file, stdin degli hook, risposte di comandi) sono non verificati: validali prima di usarli, e `JSON.parse` va in try/catch. Riusa le strutture dati già presenti invece di crearne di nuove.
- Graffe sempre dopo `if`/`else`. Nessun operatore ternario: usa `??` per i default su null/undefined, `||` per i falsy, if/else per la logica.
- Arrow function: parentesi solo con più parametri o con un default (`x => x.id`, `(a, b) => a + b`).
- Preferisci lo strategy pattern alle lunghe catene di switch o if/else.
- Preferisci il mapping dinamico delle strutture dati per quelle estensibili; il mapping statico solo per una proprietà singola, una struttura fissa o codice critico per le prestazioni.
- Centralizza la logica ripetuta in un helper del modulo condiviso (per esempio `lib.js`) invece di copiarla.
- Nessun valore hardcoded dove serve configurazione.
- Tre righe simili battono un'astrazione prematura.
- Commenti: nessuno di default, solo quando il WHY non è ovvio. Mai narrare il WHAT, mai riferirsi al task corrente. Il JSDoc sui metodi nuovi o modificati è l'eccezione.



### Testing
- Test con `node:test` in `plugins/frontend-kit/scripts/__tests__/unit/`: ogni caso è un `test('nome', ...)`. Hook e CLI si eseguono come processi figli con input JSON su stdin, così la copertura li conta. Mai API Jasmine né Jest.
- Mocking: mocka **solo** le dipendenze esterne (HTTP, API del browser come `window.postMessage`, SDK di terze parti). Mai la logica di business sotto test, mai per saltare logica. Asserisci il comportamento reale, non che un mock sia stato chiamato. Il mock è l'ultima risorsa.
- Riusa costanti e strutture esistenti: mai ridichiararle inline.
- Preferisci `async`/`await` a `fakeAsync`. `console.log` con parsimonia.
- Coverage: copri percorso di successo ed errore, tutti i rami e lo stato reattivo; dove presenti anche operazioni HTTP, error mapping, flussi di autenticazione, interceptor, guard e utility. Un test completo per metodo che copra tutti i rami e i casi limite. Componente o servizio nuovo: spec completo. Metodo nuovo: estendi la suite. Bug fix: test di regressione prima della correzione. Refactor: aggiorna i test.

- WCAG 2.2 AA come minimo.
- HTML semantico prima di tutto; nessun ruolo ARIA ridondante (`role="button"` su un `<button>`, `role="navigation"` su un `<nav>`). Un solo `main` per pagina; `role="region"` per le sezioni al suo interno.
- Accesso da tastiera con focus visibile, gestione del focus per i contenuti dinamici, gerarchia dei heading valida, contrasto 4.5:1 (3:1 per il testo grande), errori di form accessibili, zoom fino al 200%.
- Cambiare la semantica di un elemento per l'accessibilità non deve cambiarne l'aspetto: applica la classe tipografica che preserva il rendering originale, e non aggiungere classi a elementi la cui semantica non è cambiata.
- Rivalida l'accessibilità ogni volta che crei o modifichi UI.

### Documentazione
- JSDoc obbligatorio sui metodi nuovi o modificati, pubblici e privati: scopo, `@param`, `@returns`, contesto per la logica di business complessa. Aggiornalo quando il comportamento cambia.

## Workflow

Prima delle modifiche: leggi i file coinvolti, verifica il comportamento attuale, controlla i test esistenti dell'area.

Dopo le modifiche: aggiorna o aggiungi i test → lancia i test dell'area, poi la suite più ampia → verifica che non ci siano errori di sintassi o di lint → JSDoc sui metodi toccati → impatto su accessibilità e i18n per le modifiche alla UI. Se un requisito non è soddisfatto, correggilo e riverifica prima di dichiarare il task finito.

## Kit

Questo progetto usa il plugin `frontend-kit`. La configurazione è in [.claude/frontend-kit.json](.claude/frontend-kit.json) e alimenta hook, agenti e skill.

Skill: `/testing-workflow`, `/completion-gate`, `/accessibility-check`, `/docs-update`, `/i18n-sync`, `/pre-pr`, `/frontend-kit:doctor`.
Agenti: `code-rules-reviewer`, `spec-writer`, `a11y-i18n-auditor`, `docs-keeper`, `commit-preparer`, `dependency-auditor`.

Il kit fornisce anche i server MCP **Figma** (file di design, token, componenti) e **Atlassian** (Jira, Confluence). Richiedono l'autenticazione OAuth del rispettivo servizio: se un tool risponde che non sei autenticato, è quello il motivo.

`graphify` costruisce il grafo di conoscenza del progetto: usalo come prima mossa nelle analisi di architettura, quando `graphify-out/` esiste. Il grafo non si costruisce da solo — `graphify update .` è una scelta di chi lavora — ma dove c'è il kit lo tiene allineato: un hook lo riestrae dopo ogni modifica, i git hook di graphify lo ricostruiscono dopo commit, cambio di branch, merge e rebase. Il grafo è di solo codice: dei documenti (`.md`, PDF, immagini) entra solo la struttura dei titoli, non il contenuto, che richiede un LLM.

Dopo un refactor che sposta o cancella codice serve il giro completo, che pota i nodi rimasti senza file e ricalcola le community:

```zsh
node "${CLAUDE_PLUGIN_ROOT}/scripts/graphify-refresh.js"
```

`/frontend-kit:doctor` verifica che graphify, i suoi git hook e i plugin compagni (`superpowers`, `claude-code-setup`) siano a posto, e propone i comandi senza eseguirli da sé.

Esegui `/completion-gate` alla fine di ogni task.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, use the graph before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. For a precise structural lookup, run a terse `file:line` command — `graphify def NAME`, `graphify callers NAME` / `graphify callees NAME` (add `--depth 3` for callers of callers), `graphify chain FROM TO`, `graphify importers FILE`, `graphify tests NAME`, or `graphify outline FILE`; `callers` already cross-checks with rg, so do not grep again to confirm. Use `graphify query "<question>"` for a broad question about how a feature spans files. Read raw files only for the lines these commands point to. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
