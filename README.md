# Front-end Kit

Kit di sviluppo front-end per Claude Code: convenzioni, guardie automatiche, agenti e workflow riusabili su qualsiasi progetto.

Estratto da un workspace Angular multi-repo reale e generalizzato: tutto ciò che qui è parametrico era, nell'originale, hardcoded su un progetto solo.

## Installazione

Il kit è distribuito come marketplace Claude Code: una volta sola si registra il marketplace, poi si installa il plugin con lo stesso comando di qualunque altro plugin.

```zsh
claude plugin marketplace add <url-del-marketplace>
claude plugin install frontend-kit@orchestra-marketplace
```

Gli stessi comandi funzionano da dentro Claude Code come `/plugin`. Il marketplace è il contenitore (`orchestra-marketplace`), `frontend-kit` è il plugin: il marketplace potrà ospitarne altri, che si installano con `claude plugin install <plugin>@orchestra-marketplace`.

Claude Code tiene una copia del marketplace in `~/.claude/plugins/marketplaces`: non serve una cartella da mantenere né da non spostare.

Per aggiornare il kit:

```zsh
claude plugin marketplace update orchestra-marketplace
claude plugin update frontend-kit@orchestra-marketplace
```

Il primo comando scarica il sorgente nuovo, il secondo installa la versione che ne risulta. Non c'è bisogno di ricordarsene: all'avvio della sessione il kit confronta la versione installata con quella del sorgente già scaricato, e con `git ls-remote` controlla se il marketplace ha commit nuovi. Se uno dei due è indietro lo segnala con il comando esatto, e non esegue nulla da sé.

Il plugin si carica **alla sessione successiva** all'installazione.

**Piattaforme.** Il kit è verificato su macOS (suite e test end-to-end). Su Linux la suite gira allo stesso modo. Su Windows i punti che dipendono dal sistema operativo sono predisposti, ma non sono stati eseguiti su una macchina Windows: vedi [Limiti](#limiti).

Nel progetto in cui vuoi usarlo, esegui la skill `/frontend-kit:init`: rileva stack e convenzioni e genera `.claude/frontend-kit.json` e `CLAUDE.md`. Per un progetto nuovo da zero, `/frontend-kit:new`.

## Configurazione

Tutto il kit legge `.claude/frontend-kit.json` nel progetto consumatore. Senza quel file il kit è spento: nessun hook di progetto agisce. Restano attivi i comandi distruttivi e il blocco dei segreti, che valgono ovunque. Le chiavi richieste mancanti vengono segnalate all'avvio, e le regole che ne dipendono restano spente finché non sono dichiarate.

Il kit non riempie mai una chiave con un default. Le sole eccezioni sono i valori che il kit fissa: la soglia di coverage (95) e il divieto di attribuzione AI nei commit (`git.noAiAttribution`).

| Campo | Cosa fa |
|---|---|
| `framework.name` | `angular`, `react`, … Le regole specifiche del framework si attivano solo quando corrisponde |
| `framework.version` | la **major**, come intero. Adatta le regole a ciò che quella versione ha davvero: `allowSignalWrites` è segnalato da 19 in su, dove è stato rimosso, non prima. `null` = non dichiarata, tutte le regole restano attive |
| `packageManager` | il package manager consentito; gli altri vengono bloccati |
| `subprojects` | `["."]` per un repo singolo, l'elenco delle cartelle per un workspace multi-repo |
| `test.runner` | `jest` o `vitest`: decide quali API sono ammesse negli spec |
| `test.command`, `test.clearCache` | comando dei test, comando di pulizia cache |
| `test.threshold` | fissato a 95 dal kit: non è configurabile |
| `lint`, `build` | comandi usati dalla completion gate |
| `i18n.dir` | cartella dei locale |
| `i18n.reference` | il locale in cui il team **scrive** le chiavi, non una traduzione. Nessun default: dipende dal progetto, e un valore plausibile ma sbagliato invertirebbe "mancanti" e "in più" in ogni confronto. Senza, l'hook lo segnala invece di tacere |
| `styles.designSystem` | `"dls"`, `"ds-unico"` o `null`. Per `"dls"` e `"ds-unico"` il prefisso è fisso e viene dal preset corrispondente in `presets/design-system/`, non da una scelta libera |
| `styles.varPrefix`, `styles.requireFallback` | prefisso dei token del design system; con `requireFallback` ogni `var()` deve avere un fallback. Il prefisso libero resta per `designSystem: null` con un design system esterno generico |
| `docs.jsdoc`, `docs.generate`, `docs.dir` | regole e comandi di documentazione |
| `git.forge` | `github`, `gitlab` o `null` (il remoto non è un forge). Obbligatorio: non si deduce dall'URL di `origin`, che non riconosce un GitLab su un dominio aziendale. Qualunque altro valore disattiva il controllo della CLI |
| `git.protectedBranches` | branch su cui commit e push vengono bloccati. Un array vale per entrambe le azioni; `{ "commit": [...], "push": [...] }` le separa, per i casi in cui non coincidono — `develop` chiuso ai commit diretti ma aperto al push di un merge. La forma oggetto è una dichiarazione completa: una chiave omessa significa nessun branch protetto per quell'azione |
| `generated` | cartelle i cui file non vanno modificati a mano. Dalla stessa lista il kit genera `.graphifyignore`, aggiungendo `graphify-out/` |
| `graphify.keepVersions` | quante copie datate di `graphify-out/` tenere: graphify le crea ogni giorno e non le cancella |
| `graphify.logLines` | quante righe tenere nel log delle ricostruzioni (`~/.cache/graphify-rebuild.log`) |
| `credentials` | file che non vanno letti, stampati né copiati |

Framework, versione e runner sono **tre scelte indipendenti**. Una configurazione scritta col vecchio campo unico `preset: "angular-jest"` continua a funzionare senza modifiche: il kit la traduce in lettura, e `/frontend-kit:doctor` segnala quali file sono ancora nel vecchio formato.

## Cosa contiene

### Hook

Guardie automatiche, senza bisogno di invocare nulla.

| Evento | Hook | Cosa fa |
|---|---|---|
| SessionStart | `session-start` | stato git dei sottoprogetti e riepilogo della configurazione |
| PreToolUse Bash | `pre-bash-guard` | blocca il package manager sbagliato, i comandi distruttivi (valutati su ciò che la shell esegue davvero: un comando citato in una stringa o in un heredoc quotato è testo, non un'esecuzione), i test concorrenti o in background, la lettura di credenziali |
| PreToolUse Bash | `pre-commit-reminder` | blocca i commit sui branch protetti e i push che li scrivono (destinazione, non branch corrente: cancellare un branch fuso da `main` non è un push su `main`; le due politiche sono configurabili a parte), più i commit con test non rilanciati; promemoria su i18n, spec, UI e JSDoc, e sui **documenti da rivedere**: i `.md` tracciati che citano per nome (`record-test-result.js`, o lo stem se è specifico) un file di codice del commit senza essere nel commit. Il promemoria non blocca e non decide se il documento è indietro: lo dice a chi committa, che lo aggiorna (`docs-update`, `docs-keeper`) o lascia stare. Restano fuori `CHANGELOG`, piani e specifiche datati (`docs/superpowers/plans|specs`), la skill graphify e la documentazione generata (`docs.dir` con `docs.generate`), che si rigenera solo in release. Elenca al massimo cinque documenti, i più citati e più in superficie per primi |
| PreToolUse file | `pre-file-guard` | blocca la modifica di file generati e la lettura di credenziali |
| PreToolUse Edit/Write | `pre-secret-guard` | blocca la scrittura di segreti (chiavi private, token, JWT, credenziali in costanti) |
| PostToolUse Edit/Write | `post-edit-lint` | su file `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`: segnala ternari, if senza graffe, API del runner sbagliato e le regole del framework dichiarato, ciascuna solo dalla major in cui vale: su Angular constructor injection, `isDevMode()` in un helper e `allowSignalWrites`; su React le API rimosse in React 19 (`ReactDOM.render`, `propTypes`, ref stringa, Legacy Context, `react-dom/test-utils`) |
| PostToolUse Edit/Write | `post-scss-lint` | segnala `var()` senza fallback e colori hex hardcoded |
| PostToolUse Edit/Write | `post-i18n-parity` | segnala chiavi mancanti o in più rispetto al locale di riferimento |
| PostToolUse Edit/Write | `post-graphify-refresh` | riestrae il grafo graphify del sottoprogetto, staccato e in silenzio. Solo dove `graphify-out/` esiste già |
| PostToolUse / PostToolUseFailure Bash | `record-test-result` | registra in `.claude/frontend-kit-last-test.json` l'esito dell'ultimo comando di test (e la coverage, se il runner scrive un lcov in `.claude/frontend-kit-last-test.lcov` o in `coverage/lcov.info`: in Vitest o Jest basta aggiungere il reporter `lcov`), per il mod `kit-status`. In un workspace multi-repo lo scrive nel sottoprogetto in cui gira il comando (da `cd <sottoprogetto> &&`, o dalla cartella di lavoro della sessione se il comando non ha `cd`), purché sia dichiarato in `subprojects`, e lo confronta con il `test.command` e legge l'lcov di quel sottoprogetto; in un progetto singolo, o fuori dai sottoprogetti, resta nella radice |
| Stop | `stop-test-reminder` | ricorda i test non rilanciati dopo l'ultima modifica |
| SessionStart / Stop | `litellm-budget` | dove `ANTHROPIC_BASE_URL` punta a un proxy LiteLLM, ne legge in background il budget del team (il team si ricava da `/key/info`, non si dichiara) e lo scrive in `~/.cache/frontend-kit/litellm.json` per il mod `kit-status`. Ogni 5 minuti al più, mai dentro l'hook. La cache contiene solo numeri: né la chiave né le email dei membri. Senza proxy, o se non risponde, non fa nulla |

### Agenti

`code-rules-reviewer` (revisione del diff, read-only), `spec-writer` (scrive e ripara test), `a11y-i18n-auditor` (WCAG 2.2 AA e parità i18n), `docs-keeper` (JSDoc e documentazione), `commit-preparer` (perimetro del commit e messaggio), `dependency-auditor` (versioni, vulnerabilità, matrice di compatibilità).

### Skill

`/testing-workflow`, `/completion-gate`, `/accessibility-check`, `/docs-update`, `/i18n-sync`, `/pre-pr` (pull request su GitHub, merge request su GitLab: il forge viene da `git.forge` o dal remoto, il nome della skill resta uno), i generatori `/frontend-kit:init` e `/frontend-kit:new`, e `/frontend-kit:doctor` per la toolchain.

### Server MCP

Il plugin dichiara due server in `.mcp.json`, disponibili in ogni progetto in cui è attivo:

| Server | A cosa serve |
|---|---|
| `figma` | file di design, token, componenti; da design a codice |
| `atlassian` | Jira e Confluence: issue, sprint, documentazione |

Entrambi usano OAuth e vanno autenticati una volta per account: il plugin li fornisce, non li autentica. Se un tool risponde che non sei autenticato, è quello il motivo.

### Mod kit-status

Un mod di Claude Code, a parte dal kit (`plugins/kit-status`, installabile dal marketplace): mostra in status line branch, file modificati, esito dei test con la coverage rispetto alla soglia e stato degli strumenti del kit, e sopra il prompt una banda con il comando da eseguire quando qualcosa va sistemato. Legge l'esito scritto da `record-test-result` e la cache degli strumenti (`~/.cache/frontend-kit/toolchain.json`), senza rifare i calcoli. Un esito è dato per vecchio (`test ? (da rieseguire)`) se un file è stato modificato dopo l'inizio della corsa o se il commit corrente non è più quello della corsa: dopo un commit si ripete finché non rilanci i test. Solo macOS e Linux. Richiede una versione di Claude Code che supporta i mod (early access): provato su 2.1.335; su una versione più vecchia, per esempio la 2.1.241, `claude plugin list` lo dà `failed to load` (`hooks.json` con `modules` non riconosciuto) e `/frontend-kit:doctor` lo segnala con l'errore. È facoltativo: `/frontend-kit:doctor` lo suggerisce (riga `○`, con `claude plugin install kit-status@orchestra-marketplace`) senza considerarlo un requisito del kit. Il kit invece segnala, come obbligatorio, il progetto il cui `.gitignore` non ignora i due file di stato dei test che scrive lui stesso, con il comando che aggiunge le righe. Per i test dove il runner non scrive la coverage mostra soltanto ✓/✗; la coverage è scritta oggi dal runner `node` di questo repository.

### Strumenti esterni

Il kit si appoggia ad alcune cose che vivono fuori dal plugin:

| Strumento | Cos'è | Come si installa |
|---|---|---|
| `graphify` | grafo di conoscenza del progetto, base delle analisi di architettura | `pipx install graphifyy`, poi nel repository `graphify install --project --platform claude` per la skill di progetto, `graphify hook install` e `graphify update .` |
| `superpowers` | brainstorming, sviluppo guidato da subagent, debug sistematico, TDD | `claude plugin install superpowers@claude-plugins-official` |
| `claude-code-setup` | analizza un progetto e suggerisce hook, skill, agenti e MCP su misura | `claude plugin install claude-code-setup@claude-plugins-official` |
| `playwright` | pilota un browser reale per verificare in pagina le modifiche UI | `claude plugin install playwright@claude-plugins-official` |
| `gh` **o** `glab` | la CLI del forge: `/pre-pr` la usa per aprire la richiesta di merge e per leggere i branch protetti | `brew install gh` o `brew install glab` (Windows: `winget install --id GitHub.cli` / `winget install -e --id GLab.GLab`), poi `<cli> auth login` |
| `rtk` | proxy CLI personale che riduce i token degli output di shell, agganciato via hook in `~/.claude/settings.json` | `brew install rtk` (Windows: `winget install rtk-ai.rtk`) |
| `caveman` | compressione e memoria recuperabile, CLI + hook + server MCP, non legato a un progetto | `npm install -g @caveman-ai/cli`, poi `caveman setup --install`, `caveman hooks install claude`, `caveman mcp install claude --server caveman` |

Del forge si verifica **solo la CLI del remoto di questo progetto**: chi lavora su GitHub non si vede proporre `glab`, e un repository senza remoto non produce alcuna segnalazione. Installazione e autenticazione sono due stati distinti, perché falliscono in modo diverso.

`rtk` e `caveman` sono strumenti personali dell'utente, non del kit: si verificano perché cablati in `~/.claude/settings.json` e quindi attivi in ogni sessione, kit compreso — non in `.claude/frontend-kit.json`, che è per progetto.

L'autenticazione si verifica **sull'host del remoto**, non in generale. Sia `gh` sia `glab` tengono più istanze nella stessa configurazione ed escono con errore se una qualunque non risponde: chi ha un token scaduto su `gitlab.com` e lavora su un'istanza aziendale risulterebbe «non autenticato» per colpa di un host che non sta usando.

#### Il grafo di graphify

Di graphify il kit non verifica solo la presenza: dove un grafo esiste, lo tiene allineato. Un grafo fermo a ieri è peggio di nessun grafo, perché le analisi che ci si appoggiano sembrano aggiornate e non lo sono.

Il primo grafo lo costruisce `/frontend-kit:init` con `graphify update .`, che indicizza il codice senza chiavi LLM. I documenti Markdown entrano per la struttura dei titoli, non per il contenuto: il contenuto richiede un LLM, e si completa con `/graphify --update` nell'assistente, quando lo chiedi. Tutto ciò che segue si attiva solo quando `graphify-out/graph.json` esiste già, e tace del tutto altrove.

| Quando | Cosa succede |
|---|---|
| dopo ogni Edit/Write | l'hook `post-graphify-refresh` lancia `graphify update . --no-cluster` staccato dalla sessione, con esito in `~/.cache/frontend-kit/graphify-rebuild.log` |
| dopo commit, checkout, merge, rebase | i git hook di graphify, che `/frontend-kit:doctor` segnala quando mancano (`graphify hook install`, da eseguire dentro il repository) |
| a mano, dopo un refactor | `node plugins/frontend-kit/scripts/graphify-refresh.js [sottoprogetto ...]` |

Il giro a mano è l'unico completo: riestrae, **pota** e solo allora ricluster. La potatura toglie i nodi che al progetto non appartengono — quelli senza `source_file` e quelli il cui file non esiste più: stub delle librerie esterne, decoratori del framework, codice cancellato da un refactor. graphify non ha un'opzione per escluderli, e lasciarli dentro non è neutro: gonfiano le community e accorciano i cammini passando da nodi che nel progetto non esistono. Il clustering viene dopo apposta, per calcolare le community sul grafo già ripulito, e con `--no-label`: dare un nome alle community chiama un LLM, e non è una cosa da fare di nascosto dentro un refresh.

Due dettagli che evitano danni silenziosi: `PYTHONHASHSEED=0`, perché senza seme fisso le community cambiano a ogni rebuild anche a codice immutato, e un lock sul pid in `graphify-out/`, perché due `graphify update` concorrenti sullo stesso `graph.json` si sovrascrivono a vicenda — e l'hook scatta a ogni modifica.

Il kit **non dichiara un server MCP per GitHub o GitLab**, pur avendone due per Figma e Jira. La ragione è che `.mcp.json` appartiene al plugin e vale per ogni progetto che lo installa: un forge è invece una scelta per progetto, e un server da centinaia di tool lo pagherebbero anche i progetti che usano l'altro forge o nessuno. Sul piano dei token la CLI è comunque la scelta giusta per ciò che il kit fa — poche operazioni note, con output filtrabile a monte (`--jq`), contro schemi che vanno caricati e JSON che arriva intero. Se ti serve l'MCP del tuo forge per lavoro conversazionale su issue e merge request, il posto giusto è il `.mcp.json` del singolo progetto.

`/frontend-kit:doctor` ne verifica presenza e versione — insieme a quella del kit stesso, installato e sorgente — e propone i comandi mancanti:

```zsh
node plugins/frontend-kit/scripts/doctor.js
```

**Il kit non installa né aggiorna nulla durante la sessione.** Installazioni e aggiornamenti dei tool obbligatori avvengono in `/frontend-kit:init` e `/frontend-kit:doctor`, con l'autorizzazione data quando lanci la skill. Le autenticazioni (login a una CLI o a un server MCP) le lancia sempre l'utente. L'hook di avvio segnala cosa manca o è indietro, con l'esito in cache rinfrescata una volta al giorno in background, quindi un aggiornamento appena scoperto compare alla sessione successiva. Fa eccezione il confronto fra kit installato e sorgente, che legge due file locali e viene quindi rifatto a ogni sessione: altrimenti la cache terrebbe in vita per un giorno un avviso già risolto. La skill graphify sta nel repository, in `.claude/skills/graphify`, e il kit la controlla per ogni sottoprogetto. Dopo un `pipx upgrade graphifyy` va sempre rieseguito `graphify install --project --platform claude` in ogni repository: una CLI nuova con la skill vecchia documenta comandi che non esistono più. Il comando scrive nel repository la skill, la sezione graphify in `CLAUDE.md` e l'hook `PreToolUse` in `.claude/settings.json`: sono file versionati, da rivedere nel diff prima del commit.

I tool elencati sono obbligatori: senza, il kit non è pronto, e `/frontend-kit:doctor` lo segnala.

**La cache degli strumenti.** L'avvio di sessione non interroga la rete: legge `~/.cache/frontend-kit/toolchain.json` e, se è più vecchia di un giorno o le versioni delle CLI sono cambiate, la fa riscrivere in background. Le righe che dipendono dal progetto (forge, git hook, skill graphify dei sottoprogetti, `.gitignore`, reporter `lcov`) non si leggono dalla cache: si ricalcolano a ogni avvio, perché un riallineo le cambia senza toccare le versioni della macchina. `/frontend-kit:doctor` riscrive la cache a fine diagnosi, così l'avviso di sessione e il banner di `kit-status` smettono di proporre ciò che ha appena sistemato.

## Limiti

Cosa il kit **non** copre ancora, e quanto è stato davvero provato.

**I preset coprono Angular e React.** Su Vue o Svelte il kit funziona e resta utile — guardie su comandi e segreti, parità i18n, lint degli stili, perimetro del commit, convenzioni generiche come ternari e graffe — ma le regole specifiche del framework non si attivano e `/frontend-kit:new` non ha uno scaffold per loro. Aggiungere un framework richiede un `presets/<framework>/` (config, `rules.md`, `testing.md`) e una voce nella mappa di `scripts/framework-rules.js`: le regole di riga si attivano da `framework.name` e dalla major dichiarata. Le regole React sono limitate a fatti verificabili sulla documentazione (API rimosse o sostituite per major, da 16 a 19); le scelte di team — stato condiviso, caricamento dei dati, stile dei componenti — le chiede `init` al progetto e il kit non ne prescrive nessuna. Next.js si adotta come `react`, senza regole proprie per App Router o Server Components; `new` per React usa Vite e Vitest, non Next.

**`/frontend-kit:new` è stato eseguito una volta sola**, con Angular 20 e Jest: lint, test e build passano sul progetto generato. Angular 22 e il runner Vitest nativo sono combinazioni che il kit sa verificare contro il registry prima di partire, ma che non ha ancora percorso fino in fondo. Aspettati di dover correggere qualcosa al primo giro su una major diversa — e, se succede, registralo nella skill come già fatto per gli scogli noti.

**Gli hook sono tarati su un workspace Angular reale.** Il lint delle convenzioni è a livello di riga, non sull'AST: riconosce i pattern che contano nella pratica, non ogni forma sintattica possibile. È una scelta — zero dipendenze, nessun parser da tenere aggiornato — ma significa che un caso esotico può sfuggire, e che le forme ambigue vanno gestite a mano. Le dichiarazioni `type` e `interface` sono escluse dal controllo sui ternari, perché un conditional type (`T extends U ? A : B`) ha la stessa forma di un ternario senza esserlo; il tracciamento è a conteggio di graffe, quindi una dichiarazione scritta in modo molto irregolare può estendere l'esclusione oltre il proprio corpo.

**Windows non è stato verificato su una macchina reale.** I punti che dipendono dal sistema operativo sono stati sistemati: rilevamento dei binari con `where`, esecuzione di CLI installate con npm tramite shell (sono `.cmd`), confronto dei percorsi dei sottoprogetti con il separatore `/`, `npm.cmd` nello script di sincronizzazione del lockfile. Nessuno di questi è stato eseguito su Windows. I test unitari usano finti eseguibili POSIX (con shebang) e percorsi come `/usr/bin`: su Windows vanno adattati prima di misurare la soglia di quella piattaforma. `against-real-project.js` usa zsh e grep, e si rifiuta di girare su Windows. Gli script dei preset (`presets/scripts/`) sono in Node puro, e sono stati testati end-to-end solo su macOS.

**Cosa è stato verificato, e come.** Gli hook sono stati confrontati riga per riga con gli originali da cui derivano, su due progetti Angular reali: nessuna differenza sui 237 `.ts` e 44 `.scss` del backoffice, né sui `.ts` e `.scss` del checkout. La discriminazione del runner è esatta su 193 spec reali: zero falsi positivi con il runner corretto, rilevamento completo con quello sbagliato. La suite conta 453 test, misurati al 95% su righe, rami e funzioni (macOS/Linux) — fra cui l'inferenza dei test pendenti dal transcript, la destinazione reale di un `git push` nelle sue varie forme (refspec, cancellazione, tag), diciassette modi in cui un comando distruttivo può nascondersi e arrivare comunque alla shell, e un'invariante che esegue ogni hook con payload malformati — e il plugin è verificato anche *come installato*, eseguendo gli hook dalla cache di `~/.claude/plugins` invece che dal sorgente.

## Licenza e distribuzione

Nessuna licenza esplicita: valgono i diritti d'autore standard. Il kit è pensato per l'uso interno e per essere condiviso fra colleghi, non per la ridistribuzione pubblica.

Non contiene segreti, host interni né configurazioni di ambiente — le regole che porta sono però il distillato delle convenzioni di un team. Prima di pubblicarlo su un repository pubblico, verificalo con chi di dovere.

## Sviluppo del kit

Il kit si installa sempre dal marketplace remoto, anche per chi lo sviluppa. Per provare una modifica non ancora committata, avvia Claude Code con la cartella del plugin:

```zsh
claude --plugin-dir <cartella-locale>/plugins/frontend-kit
```

Questo carica il plugin per la sola sessione, senza registrare nulla. Per distribuire una modifica: commit, push, poi `claude plugin marketplace update` e `claude plugin update` come sopra.

Il kit è installato su se stesso: `.claude/frontend-kit.json` descrive questo repository, che non è un progetto front-end ma un insieme di script Node. `framework.name` è `none` perché nessuna regola di framework si applica, `packageManager` è `node` — il repo non ha un `package.json`, quindi pnpm, npm, yarn e bun vengono bloccati tutti e quattro, che qui è corretto — e `test.command` è il comando di misura qui sotto, così la gate pre-commit riconosce la vera suite del kit. La soglia di coverage (95%) è misurata davvero: il comando fallisce sotto soglia.

La suite usa il runner integrato di Node (`node:test`), senza dipendenze da installare. Ogni caso è un `test('nome', ...)` in `plugins/frontend-kit/scripts/__tests__/unit/`. Hook e CLI si eseguono come processi figli, con input JSON su stdin, come fa la CLI: così la copertura li conta.

```zsh
node plugins/frontend-kit/scripts/__tests__/coverage.js
```

Il comando misura righe, rami e funzioni su macOS e Linux, e fallisce sotto il 95% (misurato al 100%). Su ciascuna piattaforma esclude l'implementazione dell'altro sistema (`scripts/platform/`): il valore di Windows sarà misurato quando la suite girerà lì.

La suite copre gli scenari di configurazione (Angular con Jest e con Vitest, non-Angular con npm), le regole legate a una major, l'inferenza dei test pendenti dal transcript con i blocchi che ne derivano, la destinazione di un `git push` nelle sue varie forme, la traduzione dal vecchio campo `preset`, il caso senza configurazione, la diagnosi della toolchain e l'integrità del pacchetto. Un'invariante finale esegue ogni hook con payload malformati: un hook deve uscire 0 o 2, mai 1 — un hook che muore smette anche di fare la guardia. Aggiungi un caso in `scripts/__tests__/unit/` prima di cambiare un hook.

Verifica del plugin **come installato**, cioè eseguendo gli hook dalla cache di `~/.claude/plugins` con `CLAUDE_PLUGIN_ROOT` come fa la CLI:

```zsh
node plugins/frontend-kit/scripts/__tests__/installed-plugin.js
```

Confronto su un progetto reale, per vedere cosa gli hook segnalano davvero:

```zsh
node plugins/frontend-kit/scripts/__tests__/against-real-project.js angular:vitest ~/percorso/al/progetto
```

Validazione del manifest e del marketplace:

```zsh
claude plugin validate plugins/frontend-kit
claude plugin validate plugins/kit-status
claude plugin test plugins/kit-status
claude plugin validate .
```

### Versioning

`plugins/frontend-kit/.claude-plugin/plugin.json` segue semver in senso stretto, deciso guardando i commit del batch che si sta per rilasciare (non solo l'ultimo):

- almeno un `feat` → **minor** (`0.x.0`), anche se nello stesso batch ci sono anche `fix`/`chore`/`docs`;
- solo `fix`/`chore`/`docs`/`refactor` → **patch**;
- una rottura di compatibilità per chi ha già installato il kit (comando rimosso, file di preset rinominato in modo che un progetto che lo ha già copiato smetta di funzionare, config esistente non più letta) → **major**.

Il bump è un commit a sé (`chore: bump versione dopo ...`), dopo che il lavoro è già stato mergiato su `develop` — mai dentro il commit della feature.
