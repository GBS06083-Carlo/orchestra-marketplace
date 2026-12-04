---
name: init
description: Innesta il frontend-kit su un progetto esistente - rileva stack e convenzioni, genera .claude/frontend-kit.json e CLAUDE.md. Da usare quando si adotta il kit su un progetto già avviato.
model: opus
---

# init

Innesta il kit su un progetto esistente, per intero. **Non tocchi il codice applicativo**: scrivi `.claude/frontend-kit.json`, `CLAUDE.md`, gli script del kit, la voce `postinstall` di sincronizzazione del lockfile, `graphify-out/` nel `.gitignore` e i git hook del grafo. Tutto solo dopo conferma della configurazione.

Rispondi in italiano.

**Regola base: il kit si installa per intero.** Non si sceglie quali parti usare: graphify e i suoi hook, le regole del `CLAUDE.md`, gli script, le skill e i guard sono legati tra loro. L'utente configura solo i **valori** (package manager, runner, sottoprogetti, branch protetti, design system, locale di riferimento, cartelle). Un valore letto dal progetto si usa e si dichiara; un valore che viene dal kit o dal preset si propone e si conferma. Nel dubbio si chiede il valore, mai se usare un componente.

**Valori deducibili.** Se il progetto dice un valore (un file, una chiave, uno script, una dipendenza), usalo senza chiederlo e dichiaralo nel riepilogo con la fonte. Non è un default del kit: è un fatto letto dal progetto. Un valore che viene dal kit o dal preset non è mai deducibile, quindi va sempre confermato.

## 1. Rilevamento

Leggi il progetto invece di chiedere ciò che puoi dedurre.

| Cosa | Come |
|------|------|
| Package manager | lockfile presente: `pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn, `bun.lockb` → bun, `package-lock.json` → npm. Il campo `packageManager` del `package.json` prevale se c'è |
| Framework | dipendenze del `package.json`: `@angular/core`, `react`, `vue`, `svelte`. Next.js (`next`) si dichiara come `react`: il kit non ha regole proprie per l'App Router o i Server Components, e lo dici |
| Linguaggio | TypeScript se esiste un `tsconfig.json`, altrimenti JavaScript. Senza TypeScript togli dal `CLAUDE.md` la riga su `any` e il riferimento a «TypeScript» nel Workflow: sarebbero regole su un linguaggio che il progetto non usa |
| **Versione del framework** | la **major** dichiarata, da `@angular/core` o da `react` nel `package.json`: `^20.3.34` → `20`, `^18.2.0` → `18`. Se il range è ambiguo (`>=18`), leggi la versione realmente installata con `<pm> ls <pacchetto> --depth 0`. In un monorepo React le major possono divergere tra i pacchetti: la dichiarata è quella del sottoprogetto |
| Runner di test | `jest`/`jest-preset-angular`, `vitest`, `karma` tra le devDependencies, più il file di config (`jest.config.js`, `vitest.config.ts`, oppure il blocco `test` di `vite.config.ts`, che è dove un progetto React con Vite lo dichiara). In Angular 20+ guarda anche il builder del target `test` in `angular.json`: `@angular/build:unit-test` significa Vitest nativo, `@angular-devkit/build-angular:karma` significa Karma |
| Soglia di coverage | la soglia è fissata dal kit a 95 e non si chiede. Il rilevamento serve solo a sapere dove il progetto la dichiara (`coverageThreshold` in `jest.config.js`; con `@angular/build:unit-test` in `options.coverageThresholds` del target `test` di `angular.json`; `coverage.thresholds` in `vitest.config.ts` conta solo se il target imposta `runnerConfig`; in un progetto React con Vitest, `test.coverage.thresholds` in `vitest.config.ts` o in `vite.config.ts`). Se non c'è nessuna dichiarazione, dillo: non dedurla dal template |
| Comandi | script del `package.json`: `test`, `lint`, `build`, `start`, più eventuali `doc` e cache. **Lo script `test` può non essere un comando che termina**: `vitest` senza `run` (o `jest --watch`) resta in **watch** e blocca un hook o un agente. Se è così, e se esiste uno script che produce la coverage (per esempio `test:coverage`), proponi come `test.command` quello che termina e produce la coverage, e **chiedilo**: `record-test-result` registra l'esito solo per `test.command` o per un comando che lo estende con argomenti, quindi uno script con un altro nome non verrebbe riconosciuto. Se il progetto **non ha un runner di test** (nessuna dipendenza di test, nessuno script `test`), dichiaralo con `test.runner: null` e `test.command: null` d'accordo con l'utente: gli hook funzionano comunque, e non si inventa un runner |
| i18n: cartella | dei locale (`src/assets/i18n/`, `src/locales/`, `public/locales/`). Due layout: un file per lingua (`<cartella>/it-IT.json`) oppure, come in i18next, una cartella per lingua con un file per namespace (`<cartella>/<lingua>/<namespace>.json`, per esempio `src/assets/locales/it/translation.json`): nel secondo caso `i18n.dir` è la cartella che contiene le cartelle delle lingue (`src/assets/locales`) e `i18n.reference` è il nome della cartella di riferimento (`it`), non di un file |
| i18n: **riferimento** | il locale in cui il team **scrive** le chiavi, non una traduzione. Cercalo in quest'ordine: `fallbackLang`/`defaultLanguage`/`setDefaultLang` negli environment e nel bootstrap i18n; poi il locale con più chiavi (la sorgente è di norma la più completa). **Non dedurlo dalla lingua più diffusa né da una convenzione**: `en-GB` e `en-US` possono essere entrambi presenti come lingue di destinazione, senza che nessuno dei due sia la sorgente. Se resta ambiguo, chiedi: un riferimento sbagliato inverte "mancanti" e "in più" in ogni confronto |
| Design system | per dipendenza, in quest'ordine: (1) `@fabrick/orc-dls-library` tra le dipendenze del `package.json` → **DLS**, prefisso fisso `--fbk-gbs-dls-`, indipendentemente dalla presenza di `@fabrick/component-library` (la DLS lo include come dipendenza transitiva, e può comparire anche come diretta); (2) altrimenti `@fabrick/component-library` senza `@fabrick/orc-dls-library` → **DS unico**, nessun prefisso fisso; (3) altrimenti, fallback al prefisso ricorrente delle custom property SCSS per un design system esterno generico: `grep -rhoE 'var\(--[a-z-]+' src --include=*.scss \| sort \| uniq -c \| sort -rn \| head`; (4) se nemmeno il grep trova un prefisso ricorrente **e** `.claude/frontend-kit.json` non dichiara già un `styles.varPrefix`, il rilevamento non basta a dire «nessun design system»: **chiedi** quale design system usa il progetto (nessuno, DLS, DS unico, esterno generico), e solo la risposta imposta `styles.designSystem` e `styles.varPrefix`. Il `null` è una risposta dell'utente, non un default. Se invece un `styles.varPrefix` è già dichiarato in una config esistente, conservalo: l'assenza di un prefisso ricorrente nel grep non è una prova che il progetto non ne abbia uno — il grep guarda solo `src/**/*.scss`, e un prefisso può vivere altrove (altro sottoprogetto, `.css`, CSS-in-JS) |
| Documentazione | cartella `documents/`, `docs/`; script di generazione tra gli script |
| Sottoprogetti | se la radice non ha `package.json` ma le sottocartelle sì, è un workspace multi-repo: elencale |
| Branch protetti | il **flusso**, non i soli nomi: `git branch -r` per vedere se esiste un branch di integrazione (`develop`, `staging`, `release/*`) accanto a quello di default. Se il forge espone le protezioni già configurate, leggile: dicono cosa il team considera intoccabile meglio di qualunque deduzione |

Se un dato non è deducibile, chiedilo; non inventarlo e non metterci un default silenzioso. Lo stesso vale per i valori che il kit porta con sé: anche quando il progetto non dice nulla su una chiave, il valore del preset non è una risposta.

### Branch protetti: una domanda che va fatta

`protectedBranches` governa due politiche distinte — su quali branch non si committa, e verso quali non si pusha — e il repository non dice quale si voglia:

```json
"protectedBranches": { "commit": ["main", "develop"], "push": ["main"] }
```

Il caso tipico è `develop`: chiuso ai commit diretti, perché il lavoro si fa su branch dedicati, ma **aperto al push**, perché è lì che si pusha il merge. Un array solo non lo esprime — `["main", "develop"]` bloccherebbe anche quel push, e toglierlo spegnerebbe la guardia sui commit.

Le protezioni configurate sul forge sono l'indizio migliore, quando ci sono. Ricava l'host da `git remote get-url origin` e usa la CLI corrispondente, **solo se è installata e autenticata**:

| Host | Comando |
|---|---|
| GitHub | `gh api repos/{owner}/{repo}/branches --jq '.[] \| select(.protected) \| .name'` |
| GitLab, anche self-hosted | `glab api projects/:fullpath/protected_branches` — `:fullpath` è sostituito da `glab` col progetto corrente, e l'host è quello autenticato nella directory, quindi il comando è lo stesso su `gitlab.com` e su un'istanza interna |

Non dare per scontato né l'uno né l'altro: molti progetti aziendali stanno su un GitLab self-hosted, altri su Bitbucket o su un remoto che non è un forge. Se il comando non c'è, non è autenticato o il remoto è sconosciuto, non insistere e non installare nulla: chiedi e basta. È un indizio che fa risparmiare una domanda, non un prerequisito.

**`git.forge` si chiede sempre**, con tre soli valori: `github`, `gitlab`, oppure `null` se il remoto non è un forge. L'URL di `origin` è solo un suggerimento per la risposta: non decide da solo. Il rilevamento dall'URL non riconosce un GitLab su dominio aziendale (`git.azienda.it`), quindi senza questa domanda `/frontend-kit:doctor` non verificherebbe la CLI giusta. Con `gitlab` dichiarato, l'host si ricava dal remoto e l'autenticazione si verifica su quello stesso host.

Quindi: **chiedi sempre** la politica, proponendo la forma per azione come risposta più probabile quando esiste un branch di integrazione oltre a quello di default. Con un solo branch (`main` o `master`) la domanda resta: l'array `["main", "master"]` del preset è un default del kit, non una decisione del team.

Chiedilo insieme agli altri dubbi del passo 3, non come interruzione a sé: è una domanda sola, e l'utente risponde una volta.

## 2. Framework, versione, runner

Sono **tre scelte indipendenti**, non un preset unico:

```json
"framework": { "name": "angular", "version": 20 },
"test": { "runner": "vitest", ... }
```

Il preset in `presets/<framework>/` è solo lo schema di partenza: versione e runner vengono dal rilevamento, e ogni valore va confermato al passo 3. Per uno stack senza preset, chiedi se procedere con la configurazione rilevata, dichiarando che le regole specifiche del framework non saranno applicate dagli hook (restano quelle generiche: ternari, graffe, segreti, comandi distruttivi, i18n, stili).

La versione governa le regole: con `version` dichiarata il kit tace sulle regole che non valgono per quella major (per esempio `allowSignalWrites`, rimosso in Angular 19, è legittimo nelle precedenti; `propTypes`, ignorato da React 19, lo è in React 18 e prima). Se non riesci a determinarla, **chiedi**: `null` è accettabile solo se l'utente lo sceglie, e in quel caso le regole versionate restano tutte attive, com'erano prima che il campo esistesse. Non indovinare una major.

## 3. Proposta

Mostra all'utente, **prima** di scrivere, la configurazione rilevata (con la fonte di ogni valore). Poi fai le domande **una alla volta**, con lo strumento di scelta (`AskUserQuestion`): due a quattro opzioni concrete, la consigliata prima e marcata `(Recommended)`, risposta libera sempre disponibile come «Other». Non passare alla domanda successiva prima di aver registrato la risposta. Quando hai tutte le risposte, riepilogale e chiedi conferma; solo dopo elabori e scrivi. Le domande da fare sono queste, nell'ordine:

1. **Configurazione rilevata**, campo per campo, con la fonte di ogni valore: «letto dal progetto» (file e chiave) oppure «proposto dal kit» (preset o valori fissati dal kit). Solo i valori letti si presentano come fatti; quelli proposti si confermano.
2. **Campi che il kit valorizzerebbe senza che il progetto li dica**: package manager se manca il lockfile, runner, politica dei branch protetti (commit e push, anche con un solo branch), `generated`, `credentials`, `subprojects`, `docs.jsdoc`, `graphify.keepVersions` (quante copie datate di `graphify-out/` tenere), `graphify.logLines` (quante righe tenere nel log delle ricostruzioni). Ciascuno: conferma o valore dell'utente. Per le due chiavi numeriche proponi i valori suggeriti qui sotto e lascia sempre l'opzione di un numero libero.

Valori suggeriti (interi maggiori di zero):

- `graphify.keepVersions`: **1** (solo l'ultima copia), **3** (ultime tre giornate), **7** (una settimana).
- `graphify.logLines`: **500**, **2000**, **10000**. La soglia di coverage (95) e `git.noAiAttribution` (`true`) sono fissate dal kit e non si chiedono: se il progetto dichiara una soglia diversa, segnalalo nella proposta.
3. **Regole del `CLAUDE.md`**: tutte le sezioni di regole del template (convenzioni di codice, terminale, Git, testing, accessibilità e i18n, documentazione, workflow) si includono sempre, senza domanda. Le sezioni condizionali (framework, design system, spec API, comandi extra) dipendono dal rilevamento.
4. **Script del kit**: HTTPS locale (`presets/scripts/ssl/`), changelog (`presets/scripts/changelog/`), sync di `package-lock.json` (`presets/scripts/npm-lock/`, solo se il package manager non è npm). Si installano senza domanda. Se il progetto ha già uno script con lo stesso scopo, quello del progetto resta e lo segnali.
5. **Grafo**: installato per intero, come descritto al passo 6. La proposta dice che il primo grafo si genera in background e può richiedere tempo su un repository grande.
6. **Design system**, se il rilevamento non ne ha trovato uno (vedi passo 1).
7. **Libreria i18n** (solo se il progetto ha traduzioni): su Angular `@angular/localize` oppure una libreria runtime con un JSON per locale; su React una libreria runtime con un JSON per locale (`react-i18next`, `react-intl`, ...). Se il progetto la usa già (dipendenza in `package.json`), è un valore letto e non si chiede. Se non ne ha, si chiede.

Le **scelte di team React** — stato condiviso, caricamento dei dati, mock HTTP nei test, stile dei componenti, politica di `useMemo`/`useCallback` — non hanno un default del kit. Se `package.json` o il codice le dichiarano (per esempio `@tanstack/react-query`, `zustand`, `msw`), riportale in `{{ARCHITECTURE}}` come lette, con la fonte; altrimenti **chiedile** al team. Se non ne esiste una, non scrivere nessuna regola.
8. **Dati non deducibili**: descrizione del progetto (`{{PROJECT_DESCRIPTION}}`), locale di riferimento se ambiguo, politica dei branch se c'è un branch di integrazione.

Non scrivere il file con chiavi lasciate al default: ogni chiave è letta dal progetto, confermata dall'utente, o dichiarata `null` con l'utente d'accordo.

Se `CLAUDE.md` esiste già, **non sovrascriverlo**: mostra cosa aggiungeresti e chiedi se integrare, sostituire o lasciare stare. Un `CLAUDE.md` scritto a mano contiene conoscenza che il template non ha.

Se `.claude/frontend-kit.json` esiste già, mostra il diff rispetto a quello che genereresti.

## 4. Scrittura

Dopo la conferma:

1. `.claude/frontend-kit.json` — usa il preset in `${CLAUDE_PLUGIN_ROOT}/presets/<framework>/frontend-kit.json` solo come schema, e scrivi ogni campo con il valore confermato al passo 3 (letto dal progetto o accettato dall'utente), versione e runner inclusi. Non lasciare nel file un valore del preset che nessuno ha confermato o che il kit non fissa (soglia 95, `noAiAttribution`). Non omettere chiavi: il kit non riempie le chiavi mancanti, le segnala a inizio sessione e le regole che ne dipendono restano spente finché non vengono dichiarate.
2. `CLAUDE.md` — da `${CLAUDE_PLUGIN_ROOT}/presets/CLAUDE.md.template`, sostituendo i segnaposto `{{...}}` includendo tutte le sezioni di regole del template. Le sezioni condizionali (`{{FRAMEWORK_SECTION}}`, `{{DESIGN_SYSTEM_SECTION}}`, `{{API_SPEC_RULE}}`, `{{EXTRA_COMMANDS}}`) si rimuovono se non applicabili: non lasciare segnaposto vuoti nel file finale.

Fonte dei segnaposto: `{{PROJECT_NAME}}` dal `name` del `package.json`, da confermare; `{{PROJECT_DESCRIPTION}}` chiesta all'utente, non è deducibile; `{{PACKAGE_MANAGER}}`, `{{START_COMMAND}}`, `{{TEST_COMMAND}}`, `{{LINT_COMMAND}}`, `{{BUILD_COMMAND}}` dagli script confermati; `{{TEST_RUNNER}}`, `{{TEST_RUNNER_APIS}}`, `{{SPY_API}}` dal runner confermato; `{{COVERAGE_THRESHOLD}}` dalla soglia confermata; `{{I18N_DIR}}` da `i18n.dir`; `{{I18N_ATTR_RULE}}` dalla libreria i18n confermata: con `@angular/localize` la regola usa `i18n-aria-label` e non cita un pipe; con una libreria runtime cita il pipe di quella libreria (es. `translate` per `@ngx-translate/core`); su React non esistono pipe: cita il Hook o la funzione di traduzione della libreria (es. `t()` da `useTranslation` per `react-i18next`) usata anche per `aria-label`, `alt` e `title` (se il progetto non ha i18n, rimuovi la frase che lo cita); `{{EXTRA_COMMANDS}}` dagli altri script che l'utente vuole in tabella.

Due segnaposto richiedono una verifica prima di essere riempiti:
- `{{TEST_CONFIG_FILE}}` è il file dove la soglia di coverage è **davvero** dichiarata (vedi la riga «Soglia di coverage» del passo 1), non il file di config del runner per default. Se il progetto non dichiara nessuna soglia, riscrivi la frase del template senza affermare che è applicata, e segnalalo nella proposta. Il template non è una prova.
- `{{DOCS_DIR}}`: `docs.dir` non è deducibile in modo affidabile. Se il progetto ha una cartella di documentazione (`documents/`, `docs/`), **chiedi** conferma; se l'utente non vuole documentazione generata, rimuovi la frase che la cita. Non improvvisarne una.

Per `{{FRAMEWORK_SECTION}}` leggi `${CLAUDE_PLUGIN_ROOT}/presets/<framework>/rules.md` (`angular` o `react`): contiene le regole raggruppate per soglia di versione. Includi **solo** quelle che la major rilevata raggiunge, senza intestazioni di soglia nel file finale. Per `{{TESTING_FRAMEWORK_RULES}}` usa allo stesso modo `${CLAUDE_PLUGIN_ROOT}/presets/<framework>/testing.md`; i segnaposto che contiene (per esempio `{{SPY_API}}` in quello Angular) si sostituiscono come gli altri. Per uno stack senza preset (Vue, Svelte) rimuovi entrambe le sezioni.

Per `{{ARCHITECTURE}}` descrivi la struttura reale che hai letto (routing, cartelle principali, servizi trasversali), non una struttura generica. È la sezione che rende il `CLAUDE.md` utile.

Per `{{DESIGN_SYSTEM_SECTION}}`, la regola dipende da cosa hai rilevato al passo 1:
- **DLS**: cita il prefisso fisso `--fbk-gbs-dls-`, il fallback obbligatorio su ogni `var()`, e che i componenti disponibili sono quelli di `@fabrick/orc-dls-library`.
- **DS unico**: spiega che i componenti sono web component (`<fbk-button>`, `<fbk-input>`, ecc.), che i token non hanno un prefisso unico — sono nomi semantici come `--color-absolute-*` — e di preferire comunque un token esistente a un valore hardcoded quando ce n'è uno.
- **DS unico con il wrapper React** (`@fabrick/react-component-library` tra le dipendenze): è comunque il DS unico, ma la regola cambia dicitura. I componenti sono quelli `Fbk*` importati dal wrapper (non i tag `<fbk-*>`), gli eventi custom diventano prop `onXxx` in camelCase. Stili e componenti si caricano **dagli export del pacchetto**, non dai file `lib/…css` che usa `angular.json`: nel punto d'ingresso (`main.tsx`/`main.jsx`) `import "@fabrick/component-library"` seguito da `@fabrick/component-library/style`, `/icons`, `/fonts` e `/variables` (elenco in `presets/design-system/ds-unico.json`, sezione `react`; `/style` corrisponde a `lib/component-library.css`). In TypeScript questi import CSS possono richiedere `// @ts-expect-error` perché il pacchetto non ne dichiara i tipi. Se il progetto ha già questi import, riportali come letti; il `style.css` citato dal README del wrapper non corrisponde a nessun export di `@fabrick/component-library` 0.31.
- **prefisso generico rilevato** (comportamento invariato): scrivi la regola di usarlo con fallback e di non hardcodare i valori che esistono come token.

Se l'utente non conferma un design system, ometti la sezione.

### Gli script del kit si installano tutti

`presets/scripts/` (HTTPS locale, changelog, sincronizzazione di `package-lock.json`) fa parte del kit: si copia senza chiedere se usarlo (la sincronizzazione solo se il package manager non è npm). `frontend-kit:init` non tocca il codice applicativo, quindi dove il progetto ha già uno script con lo stesso scopo, quello del progetto resta e lo segnali nel riepilogo.

#### Sincronizzazione di `package-lock.json`

Con pnpm, yarn o bun si usa sempre quel gestore, tranne che per rigenerare `package-lock.json`: l'unico npm ammesso è lo script (`presets/scripts/npm-lock/`, agganciato allo script `version` e non a `postinstall`), che si installa perché le pipeline di rilascio spesso restano su npm e un lockfile fermo diverge in silenzio dalle dipendenze reali. Il guard lascia passare solo `npm install --package-lock-only`. Con **npm** lo script non si installa e non si aggancia nulla: `npm install` aggiorna già `package-lock.json`. Nel `CLAUDE.md` va la regola che `package-lock.json` è generato e non si modifica a mano (segnaposto `{{NPM_LOCK_RULE}}`); non è una regola «solo pnpm».

## 5. Verifica

Dopo la scrittura, conferma che:

- `.claude/frontend-kit.json` è JSON valido;
- i comandi dichiarati esistono davvero tra gli script del `package.json`;
- la cartella i18n dichiarata esiste, se dichiarata;
- i branch elencati in `protectedBranches` esistono: un nome sbagliato non dà errore, semplicemente non protegge nulla. Il preset elenca anche branch che un repo può non avere (per esempio `master` nel preset Angular): **chiedi** se rimuoverli prima di scrivere il file, e non rimuoverli in silenzio.

Poi riassumi: file creati, preset scelto, cosa hai assunto e che la sessione va riavviata perché gli hook rileggano la configurazione.

Il kit porta con sé i server MCP `figma` e `atlassian`: vanno autenticati una volta per account, e l'autenticazione la chiede l'utente. `/frontend-kit:doctor` installa e verifica i tool obbligatori (`graphify`, `superpowers`, `claude-code-setup`, `playwright`, `gh` o `glab`), come previsto al passo 6; `rtk` e `caveman` sono obbligatori come gli altri e rientrano nella stessa installazione.

## 6. Grafo di conoscenza

`graphify` costruisce il grafo da cui partono le analisi di architettura. Il kit lo tiene allineato ma **non lo costruisce**: su un repository grande l'estrazione costa, ed è una scelta di chi lavora. Verifica se esiste già:

```zsh
ls graphify-out/graph.json
```

Il grafo fa parte del kit: va installato per intero, nel repository (non nella radice di un workspace). L'ordine è questo, e ogni passo dipende dal precedente:

1. **Tool obbligatori.** Esegui `/frontend-kit:doctor` (diagnosi con `node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.js"`). Installa i tool obbligatori mancanti: la conferma di questa installazione vale come autorizzazione. Se un comando non può girare da qui, dai all'utente il comando esatto con il prefisso `!`. Rilancia la diagnosi finché non ci sono righe `missing` sui tool obbligatori. Finché non è così, non andare avanti.
2. **Skill di progetto.** Prima di installare, verifica se `.claude/CLAUDE.md` esiste già. Poi, nel repository, `graphify install --project --platform claude`: scrive la skill in `.claude/skills/graphify/`, la sezione `## graphify` in `CLAUDE.md` e l'hook `PreToolUse` in `.claude/settings.json`. Il comando crea anche `.claude/CLAUDE.md`, che duplica la sezione del `CLAUDE.md` radice: se non esisteva prima, rimuovilo. Non creare altri file di istruzioni, le regole vanno in `CLAUDE.md`. Verifica con `grep -c '^## graphify' CLAUDE.md`: deve dare `1`; se ne trovi più di una, tieni quella generata e rimuovi le altre a mano. Il diff di questi file va mostrato all'utente prima del commit.
3. **Hook del grafo.** Nel repository, `graphify hook install` (idempotente, in primo piano). Installa i git hook che ricostruiscono il grafo dopo commit, cambio di branch, merge e rebase.
4. **Primo grafo.** `graphify update .` (costruisce il grafo di codice senza chiavi LLM). Non serve `run_in_background`: su un repository grande può richiedere tempo, ma è sincrono e il suo esito va riportato. Il grafo è di solo codice, e la nota sul grafo è già nel template del `CLAUDE.md`. Prima di costruirlo, esegui `node "${CLAUDE_PLUGIN_ROOT}/scripts/graphify-ignore.js"`: scrive `.graphifyignore` alla radice dalla lista `generated` della config, più `graphify-out/`. Se il file esiste, aggiunge solo le voci mancanti e non tocca le righe scritte dal team. Da quel momento gli hook del kit aggiornano il grafo a ogni modifica, come già fanno.

Il grafo è quindi già pronto quando la sessione riparte, oppure lo diventa in background. Dopo un refactor che sposta o cancella codice, `node "${CLAUDE_PLUGIN_ROOT}/scripts/graphify-refresh.js"` fa il giro completo — estrazione, potatura dei nodi rimasti senza file, ricalcolo delle community.

Le copie datate di `graphify-out/` le gestisce il kit: a ogni aggiornamento ne tiene solo le ultime `graphify.keepVersions`. Graphify da solo non ne cancella nessuna, e senza questo limite il disco si riempie. Nella stessa passata il kit tronca anche il log delle ricostruzioni (`~/.cache/graphify-rebuild.log`) alle ultime `graphify.logLines` righe.

`graphify-out/` va aggiunto al `.gitignore`, se non c'è già: il grafo è rigenerabile, cambia a ogni modifica e in un repository condiviso produce conflitti su ogni merge. `graphify hook install` registra un merge driver per `graph.json`, quindi non serve versionarlo.

Con Vitest o Jest, la config dei test deve includere `lcov` tra i reporter della coverage (`coverage.reporter` in Vitest, `coverageReporters` in Jest): senza, la barra di `kit-status` non mostra le percentuali. Se manca, proponi la riga da aggiungere (di solito `['html', 'text', 'lcov']`, conservando i reporter già presenti) e applicala solo dopo la conferma dell'utente. `coverage/` va nel `.gitignore`, se non c'è già.

Anche `.claude/frontend-kit-last-test.json` e `.claude/frontend-kit-last-test.lcov` vanno nel `.gitignore`, se non ci sono già: sono l'esito dell'ultima esecuzione dei test, cambia a ogni corsa e vale solo per chi l'ha lanciata.
