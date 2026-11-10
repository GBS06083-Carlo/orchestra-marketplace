---
name: fe-kit-init
description: Innesta il frontend-kit su un progetto esistente - rileva stack e convenzioni, genera .claude/frontend-kit.json e CLAUDE.md. Da usare quando si adotta il kit su un progetto già avviato.
---

# fe-kit-init

Innesta il kit su un progetto esistente. **Non tocchi il codice applicativo**: scrivi solo `.claude/frontend-kit.json` e `CLAUDE.md`, e solo dopo conferma.

Rispondi in italiano.

## 1. Rilevamento

Leggi il progetto invece di chiedere ciò che puoi dedurre.

| Cosa | Come |
|------|------|
| Package manager | lockfile presente: `pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn, `bun.lockb` → bun, `package-lock.json` → npm. Il campo `packageManager` del `package.json` prevale se c'è |
| Framework | dipendenze del `package.json`: `@angular/core`, `react`, `vue`, `svelte` |
| **Versione del framework** | la **major** dichiarata, da `@angular/core` (o equivalente) nel `package.json`: `^20.3.34` → `20`. Se il range è ambiguo (`>=18`), leggi la versione realmente installata con `<pm> ls @angular/core --depth 0` |
| Runner di test | `jest`/`jest-preset-angular`, `vitest`, `karma` tra le devDependencies, più il file di config (`jest.config.js`, `vitest.config.ts`). In Angular 20+ guarda anche il builder del target `test` in `angular.json`: `@angular/build:unit-test` significa Vitest nativo, `@angular-devkit/build-angular:karma` significa Karma |
| Soglia di coverage | `coverageThreshold` in `jest.config.js`; con `@angular/build:unit-test` in `options.coverageThresholds` del target `test` di `angular.json`; `coverage.thresholds` in `vitest.config.ts` conta solo se il target imposta `runnerConfig`. Se non c'è nessuna soglia, dillo: non dedurla dal template |
| Comandi | script del `package.json`: `test`, `lint`, `build`, `start`, più eventuali `doc` e cache |
| i18n: cartella | dei locale (`src/assets/i18n/`, `src/locales/`, `public/locales/`) |
| i18n: **riferimento** | il locale in cui il team **scrive** le chiavi, non una traduzione. Cercalo in quest'ordine: `fallbackLang`/`defaultLanguage`/`setDefaultLang` negli environment e nel bootstrap i18n; poi il locale con più chiavi (la sorgente è di norma la più completa). **Non dedurlo dalla lingua più diffusa né da una convenzione**: `en-GB` e `en-US` possono essere entrambi presenti come lingue di destinazione, senza che nessuno dei due sia la sorgente. Se resta ambiguo, chiedi: un riferimento sbagliato inverte "mancanti" e "in più" in ogni confronto |
| Design system | per dipendenza, in quest'ordine: (1) `@fabrick/orc-dls-library` tra le dipendenze del `package.json` → **DLS**, prefisso fisso `--fbk-gbs-dls-`, indipendentemente dalla presenza di `@fabrick/component-library` (la DLS lo include come dipendenza transitiva, e può comparire anche come diretta); (2) altrimenti `@fabrick/component-library` senza `@fabrick/orc-dls-library` → **DS unico**, nessun prefisso fisso; (3) altrimenti, fallback al prefisso ricorrente delle custom property SCSS per un design system esterno generico: `grep -rhoE 'var\(--[a-z-]+' src --include=*.scss \| sort \| uniq -c \| sort -rn \| head`; (4) se nemmeno il grep trova un prefisso ricorrente **e** `.claude/frontend-kit.json` non esiste o non dichiara già un `styles.varPrefix`, nessun design system: `styles.designSystem` e `styles.varPrefix` restano `null`, senza chiederlo. Se invece un `styles.varPrefix` è già dichiarato in una config esistente, conservalo: l'assenza di un prefisso ricorrente nel grep non è una prova che il progetto non ne abbia uno — il grep guarda solo `src/**/*.scss`, e un prefisso può vivere altrove (altro sottoprogetto, `.css`, CSS-in-JS) |
| Documentazione | cartella `documents/`, `docs/`; script di generazione tra gli script |
| Sottoprogetti | se la radice non ha `package.json` ma le sottocartelle sì, è un workspace multi-repo: elencale |
| Branch protetti | il **flusso**, non i soli nomi: `git branch -r` per vedere se esiste un branch di integrazione (`develop`, `staging`, `release/*`) accanto a quello di default. Se il forge espone le protezioni già configurate, leggile: dicono cosa il team considera intoccabile meglio di qualunque deduzione |

Se un dato non è deducibile, chiedilo; non inventarlo e non metterci un default silenzioso.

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

**Dichiara `git.forge` quando il rilevamento automatico non può farcela.** Il kit lo ricava dall'URL di `origin`, che riconosce `github.com` e `gitlab.com` ma non un GitLab self-hosted su un dominio aziendale (`git.azienda.it`, `scm.interno`). In quel caso scrivi `"forge": "gitlab"` nella config: senza, `/fe-kit-doctor` non verificherà la CLI e `/pre-pr` non saprà se parlare di merge request o di pull request. Se il remoto non è un forge, lascialo `null`.

Quindi: se esiste un branch di integrazione oltre a quello di default, **chiedi** come trattarlo, proponendo la forma per azione come risposta più probabile. Se c'è solo `main` (o `master`), la domanda non serve: le due politiche coincidono e l'array del preset va bene così com'è.

Chiedilo insieme agli altri dubbi del passo 3, non come interruzione a sé: è una domanda sola, e l'utente risponde una volta.

## 2. Framework, versione, runner

Sono **tre scelte indipendenti**, non un preset unico:

```json
"framework": { "name": "angular", "version": 20 },
"test": { "runner": "vitest", ... }
```

Il preset in `presets/<framework>/` dà i valori di partenza; versione e runner vengono dal rilevamento. Per uno stack senza preset usa comunque la configurazione rilevata e dichiara all'utente che le regole specifiche del framework non saranno applicate dagli hook (restano attive quelle generiche: ternari, graffe, segreti, comandi distruttivi, i18n, stili).

La versione governa le regole: con `version` dichiarata il kit tace sulle regole che non valgono per quella major (per esempio `allowSignalWrites`, rimosso in Angular 19, è legittimo nelle precedenti). Se non riesci a determinarla, lascia `null` e dillo: le regole versionate restano tutte attive, com'erano prima che il campo esistesse. Non indovinare una major.

## 3. Proposta

Mostra all'utente, **prima** di scrivere:

- la configurazione rilevata, campo per campo, distinguendo ciò che hai letto dal progetto da ciò che stai assumendo;
- quali file creerai o modificherai;
- le domande rimaste aperte — il locale di riferimento se ambiguo, la politica dei branch se c'è un branch di integrazione — tutte insieme, non una alla volta.

Se `CLAUDE.md` esiste già, **non sovrascriverlo**: mostra cosa aggiungeresti e chiedi se integrare, sostituire o lasciare stare. Un `CLAUDE.md` scritto a mano contiene conoscenza che il template non ha.

Se `.claude/frontend-kit.json` esiste già, mostra il diff rispetto a quello che genereresti.

## 4. Scrittura

Dopo la conferma:

1. `.claude/frontend-kit.json` — parti dal preset in `${CLAUDE_PLUGIN_ROOT}/presets/<framework>/frontend-kit.json` e sovrascrivi i campi con i valori rilevati, versione e runner inclusi.
2. `CLAUDE.md` — da `${CLAUDE_PLUGIN_ROOT}/presets/CLAUDE.md.template`, sostituendo i segnaposto `{{...}}`. Le sezioni opzionali (`{{FRAMEWORK_SECTION}}`, `{{DESIGN_SYSTEM_SECTION}}`, `{{API_SPEC_RULE}}`, `{{EXTRA_COMMANDS}}`) si rimuovono se non applicabili: non lasciare segnaposto vuoti nel file finale.

Due segnaposto richiedono una verifica prima di essere riempiti:
- `{{TEST_CONFIG_FILE}}` è il file dove la soglia di coverage è **davvero** dichiarata (vedi la riga «Soglia di coverage» del passo 1), non il file di config del runner per default. Se il progetto non dichiara nessuna soglia, riscrivi la frase del template senza affermare che è applicata, e segnalalo nella proposta. Il template non è una prova.
- `{{DOCS_DIR}}`: se `docs.dir` è `null` nel preset, rimuovi la frase che lo contiene, senza improvvisarne una.

Per `{{FRAMEWORK_SECTION}}` su Angular, leggi `${CLAUDE_PLUGIN_ROOT}/presets/angular/rules.md`: contiene le regole raggruppate per soglia di versione. Includi **solo** quelle che la major rilevata raggiunge, senza intestazioni di soglia nel file finale. Per uno stack non-Angular rimuovi la sezione e rivedi le regole di Testing che citano `TestBed` e `HttpTestingController`.

Per `{{ARCHITECTURE}}` descrivi la struttura reale che hai letto (routing, cartelle principali, servizi trasversali), non una struttura generica. È la sezione che rende il `CLAUDE.md` utile.

Per `{{DESIGN_SYSTEM_SECTION}}`, la regola dipende da cosa hai rilevato al passo 1:
- **DLS**: cita il prefisso fisso `--fbk-gbs-dls-`, il fallback obbligatorio su ogni `var()`, e che i componenti disponibili sono quelli di `@fabrick/orc-dls-library`.
- **DS unico**: spiega che i componenti sono web component (`<fbk-button>`, `<fbk-input>`, ecc.), che i token non hanno un prefisso unico — sono nomi semantici come `--color-absolute-*` — e di preferire comunque un token esistente a un valore hardcoded quando ce n'è uno.
- **prefisso generico rilevato** (comportamento invariato): scrivi la regola di usarlo con fallback e di non hardcodare i valori che esistono come token.

Se non hai rilevato nulla, ometti la sezione come oggi.

### Gli script del kit non entrano da soli

`presets/scripts/` contiene materiale che il kit sa installare — HTTPS locale, changelog, sincronizzazione del lockfile npm — ma `fe-kit-init` **non tocca il codice applicativo**, e questi sono file del progetto come gli altri.

Quindi: se il progetto non ha uno `start:https` o una configurazione di changelog, **segnalali** nella proposta del passo 3 come cosa disponibile e copiali solo se l'utente lo chiede. Se li ha già, non proporre nulla: quelli esistenti valgono più dei nostri, perché sono tarati sul progetto.

#### Sincronizzazione di `package-lock.json` (npm) quando il package manager non è npm

Se il package manager rilevato è pnpm, yarn o bun, **chiedi esplicitamente** all'utente se vuole il sync di `package-lock.json` (`presets/scripts/npm-lock/`, con lo script `postinstall`). Non è una scelta da dare per scontata né da scartare: le pipeline di rilascio spesso restano su npm e un lockfile npm fermo diverge in silenzio dalle dipendenze reali. Non è un'incoerenza con il package manager di sviluppo, e il sync non va scritto come regola «solo pnpm».

- Se sì: copia lo script, aggiungi il `postinstall` e inserisci nel `CLAUDE.md` la regola che `package-lock.json` è generato e non si modifica a mano (segnaposto `{{NPM_LOCK_RULE}}`).
- Se no: rimuovi il segnaposto. Se il progetto ha già lo script, mantienilo e non chiedere.

## 5. Verifica

Dopo la scrittura, conferma che:

- `.claude/frontend-kit.json` è JSON valido;
- i comandi dichiarati esistono davvero tra gli script del `package.json`;
- la cartella i18n dichiarata esiste, se dichiarata;
- i branch elencati in `protectedBranches` esistono: un nome sbagliato non dà errore, semplicemente non protegge nulla. Il preset elenca anche branch che un repo può non avere (per esempio `master` nel preset Angular): rimuovi i nomi inesistenti prima di scrivere il file, e riportalo nel riepilogo.

Poi riassumi: file creati, preset scelto, cosa hai assunto e che la sessione va riavviata perché gli hook rileggano la configurazione.

Segnala infine che il kit porta con sé i server MCP `figma` e `atlassian` (da autenticare una volta per account) e che `/fe-kit-doctor` verifica gli strumenti esterni — `graphify`, `superpowers`, `claude-code-setup`, `playwright`. Non eseguirlo di tua iniziativa: è l'utente a decidere se installare software sulla propria macchina.

## 6. Grafo di conoscenza

`graphify` costruisce il grafo da cui partono le analisi di architettura. Il kit lo tiene allineato ma **non lo costruisce**: su un repository grande l'estrazione costa, ed è una scelta di chi lavora. Verifica se esiste già:

```zsh
ls graphify-out/graph.json
```

Se non c'è, proponi — senza eseguirli — i due comandi che lo mettono in piedi, da lanciare **in ciascun repository**, non dalla radice di un workspace:

| Comando | Cosa fa |
|---|---|
| `graphify extract .` | costruisce il grafo la prima volta |
| `graphify hook install` | installa i git hook che lo ricostruiscono dopo commit, cambio di branch, merge e rebase |

Spiega cosa cambia una volta che il grafo esiste: l'hook del kit lo riestrae dopo ogni modifica, e `node "${CLAUDE_PLUGIN_ROOT}/scripts/graphify-refresh.js"` fa il giro completo — estrazione, potatura dei nodi rimasti senza file, ricalcolo delle community — da lanciare dopo un refactor che sposta o cancella codice.

Ricorda anche di aggiungere `graphify-out/` al `.gitignore`, se non c'è già: il grafo è rigenerabile, cambia a ogni modifica e in un repository condiviso produce conflitti su ogni merge. Versionarlo è una scelta legittima — `graphify hook install` registra apposta un merge driver che unisce due `graph.json` — ma va decisa dal team, non da te.
