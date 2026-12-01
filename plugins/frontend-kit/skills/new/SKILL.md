---
name: new
description: Crea un progetto front-end nuovo con la configurazione del kit - scaffold, test con soglia di coverage, lint, i18n, documentazione e overlay .claude/. Da usare quando si parte da zero.
model: opus
---

# new

Crea un progetto nuovo già configurato secondo il kit. Rispondi in italiano.

## 1. Chiarisci prima di generare

Raccogli le scelte **una domanda alla volta**, con lo strumento di scelta (`AskUserQuestion`), come fa Claude quando chiede di decidere:

- ogni domanda ha da 2 a 4 opzioni concrete; l'opzione consigliata è la prima e porta `(Recommended)`;
- la risposta libera resta disponibile come «Other», quindi per i testi (nome, descrizione, lingue) basta un'opzione tipo «Scrivo io»;
- non passare alla domanda successiva prima di aver registrato la risposta;
- quando hai tutte le risposte, riepilogale in un solo messaggio e chiedi conferma prima di generare. Solo dopo la conferma elabori le risposte e lanci lo scaffold.

Ordine, saltando le domande che le risposte precedenti rendono inutili:

1. nome e cartella;
2. descrizione del progetto;
3. versione del framework: ultima stabile dal registry e le due major precedenti, con i valori letti dal registry;
4. runner di test (Jest o Vitest);
5. package manager;
6. lingue da supportare;
7. lingua sorgente;
8. libreria i18n: `@angular/localize` (traduzione a build time) oppure una libreria runtime con un JSON per locale (per esempio `@ngx-translate/core`), verificata sulla major scelta;
9. design system (solo Angular: nessuno / DLS / DS unico / esterno generico);
10. HTTPS locale (sì/no);
11. forge del progetto (`git.forge`: `github`, `gitlab`, `null`);
12. branch protetti per i commit (`git.protectedBranches.commit`);
13. branch protetti per il push (`git.protectedBranches.push`);
14. `graphify.keepVersions`;
15. `graphify.logLines`.

Dettagli per le domande:

- **versione del framework**: le opzioni vengono dal registry (`<pm> view @angular/core dist-tags --json`). Non assumere una major: la scelta è dell'utente;
- **design system**, solo Angular: per DLS e DS unico il prefisso di token è fisso nel preset (`presets/design-system/`) e non va mai chiesto né dedotto. Per un framework diverso da Angular restano solo nessuno ed esterno generico;
- **forge**: non si deduce dall'URL, perché il remoto ancora non esiste;
- **branch protetti**: si chiedono sempre, anche con un solo branch, perché il kit non sceglie al posto del team;
- **graphify**: i valori suggeriti sono quelli di `frontend-kit:init`, con l'opzione di un numero libero.

Le cose che il progetto dice da sé (per esempio la versione di Node installata) non si chiedono: si leggono e si dichiarano.

Verifica i prerequisiti sulla macchina (package manager, CLI del framework, Node) e dichiara cosa manca invece di procedere e fallire a metà.

**Node va confrontato con la major scelta, non solo letto.** `node --version` da solo non dice nulla: la soglia dipende dalla major del framework e va letta dal registry:

```
<pm> view @angular/cli@<major> engines --json   # array: una voce per versione della major
```

Il risultato è un array con una voce per ogni versione della major: usa l'ultima (la più recente) e leggi il campo `node`, per esempio `"^22.22.3 || ^24.15.0 || >=26.0.0"` per la major 22. Il requisito è soddisfatto se la versione installata cade in uno dei rami del range.

Se la versione installata non soddisfa `engines.node`, fermati e dillo prima dello scaffold. Puoi usare un Node già installato che soddisfa il requisito (per esempio via nvm o fnm) solo per i comandi di questo scaffold, come `PATH` del singolo comando: non cambiare il default della macchina senza che l'utente lo chieda. Se nessuna versione installata basta, proponi l'installazione di quella richiesta o una major del framework compatibile con il Node presente.

### Verifica la combinazione prima di generare

Versione e runner non sono indipendenti, e il vincolo è **leggibile dal registry** invece che da ricordare:

| Domanda | Comando |
|---|---|
| Questa major supporta Vitest nativo, e con quale versione? | `<pm> view @angular/build@<major> peerDependencies --json` → campo `vitest`; se assente, il builder nativo non c'è e servirebbe AnalogJS |
| `jest-preset-angular` copre questa major? | `<pm> view jest-preset-angular@latest peerDependencies --json` → range di `@angular/core` |
| Quale major del linter si installa? | `angular-eslint@<major di @angular/core>` |

Se la combinazione non regge, dillo **prima** di iniziare lo scaffold e proponi l'alternativa più vicina (un'altra major, o l'altro runner). Scoprirlo a metà installazione lascia una cartella da ripulire.

## 2. Scaffold

Genera il progetto con la CLI del framework **alla major scelta** (`ng new` risolve `@angular/cli` alla più recente se non la fissi), usando il package manager scelto e disattivando ciò che il kit sostituisce.

Un comando alla volta, in foreground, con timeout adeguati. Riporta l'esito reale di ciascuno.

Ogni comando del package manager (`pnpm`, `npm`, `yarn`, `bun`) va lanciato con un `cd <cartella del progetto>` come primo elemento, seguito da `&&`, `;` o a capo. Il guard `pre-bash-guard` giudica il comando con la config della cartella indicata solo se il `cd` iniziale è unico; con un `export PATH=...` davanti il guard ricade sulla config della sessione e blocca il comando. Per un Node diverso dal default, metti `export PATH=...` dopo il `cd`: `cd <progetto> && export PATH=... && pnpm install`.

## 3. Configurazione

Sopra lo scaffold aggiungi, in quest'ordine, verificando a ogni passo che il progetto resti funzionante:

1. **Test**: il runner scelto, con soglia di coverage al 95% su tutte le metriche. Dove va la soglia dipende dal builder:
   - **Angular con Vitest** (`@angular/build:unit-test`): nel target `test` di `angular.json`, in `options.coverageThresholds` con `statements`, `branches`, `functions`, `lines` a 95 e `coverage: true`. Il builder legge `vitest.config.ts` solo se il target imposta `runnerConfig`: senza quell'opzione le soglie nel file sono ignorate. Con `runnerConfig` attivo, le opzioni del builder sovrascrivono per chiave `coverage.thresholds` del file. Usa `angular.json` e non impostare `runnerConfig` salvo necessità.
   - **Jest** e altri casi: in `jest.config.js` o `vitest.config.ts`.
   Verifica con un run.
   Con Vitest il provider di coverage non viene installato dallo scaffold: aggiungi `@vitest/coverage-v8` alla stessa major di Vitest, altrimenti il run di coverage non parte.
2. **Lint**: ESLint con le regole TypeScript e quelle di accessibilità sui template. `ng add angular-eslint` non esclude le cartelle generate: aggiungi alla config del lint le voci della lista `generated` del preset (`presets/angular/frontend-kit.json`, cioè `dist`, `coverage`, `node_modules`, `.angular`, `documents`), altrimenti il report di coverage e le pagine di Compodoc fanno fallire il lint.
3. **i18n**: la libreria è quella scelta alla domanda 8 (mai dichiarata d'ufficio). Verifica che supporti la major del framework e applica la regola di `CLAUDE.md` corrispondente. Cartella dei locale con un file per lingua, tutti con le stesse chiavi fin dall'inizio.
4. **Documentazione**: generatore di documentazione dal codice e cartella `documents/`. Il generatore scrive asset e pagine in `documents/`, che è output generato: va escluso dal lint, come al punto 2.
5. **Changelog**: `auto-changelog` configurato da `presets/scripts/changelog/` — copia il template e fondi il frammento nel `package.json`, dopo averlo adattato al progetto (link ai ticket, `npm run changelog` → `<package manager> run changelog`). Le istruzioni sono nella sezione `changelog/` di `presets/scripts/README.md` (la cartella non ha un README proprio). Verifica con almeno un commit convenzionale (`feat:` o `fix:`): con zero commit il changelog esce vuoto e non prova nulla.
6. **HTTPS locale**: copia `presets/scripts/ssl/` negli script del progetto e aggiungi `start:https`, come parte del kit. Non riscrivere quegli script: sono già collaudati e configurabili dall'ambiente. Il certificato con `mkcert` si crea solo se l'utente lo chiede: `mkcert -install` modifica il trust store di sistema, e va eseguito solo con conferma esplicita. La cartella del certificato va in `.gitignore`: contiene una chiave privata.
7. **Design system**, se è stato scelto DLS o DS unico: applica i valori del preset corrispondente (`presets/design-system/dls.json` o `.../ds-unico.json`) **senza chiedere né dedurre il prefisso**:
   - installa la dipendenza (`package` del preset);
   - aggiungi gli stili globali del preset (`styles.globalStyles`) ad `angular.json`, nell'ordine dato;
   - se il preset ha `assets` non vuoto (solo DLS), aggiungi quella voce agli assets di `angular.json`;
   - se il preset ha `htmlRootClass` non nullo (solo DLS), aggiungi quella classe al tag `<html>` di `src/index.html`;
   - scrivi `styles.varPrefix`, `styles.requireFallback` e `styles.designSystem` (`"dls"` o `"ds-unico"`) in `.claude/frontend-kit.json` con i valori del preset, non con valori chiesti allo sviluppatore. Per DS unico `styles.varPrefix` resta `null`: non è "non ancora configurato", è il valore corretto perché quel design system non ha un prefisso unico.
8. **Lockfile npm per il rilascio**, solo con pnpm, yarn o bun (con npm `npm install` aggiorna già `package-lock.json`: salta il punto): le pipeline di rilascio restano tipicamente su npm anche quando lo sviluppo usa un altro gestore. Copia `presets/scripts/npm-lock/` e aggancia `sync-npm-lock.js` allo script `version` del `package.json`, dopo il changelog e prima di `git add` (fondendolo con un `version` già esistente, non sovrascrivendolo). Istruzioni nella sezione `npm-lock/` di `presets/scripts/README.md` (la cartella non ha un README proprio).
   Se `pnpm install` si ferma con `ERR_PNPM_IGNORED_BUILDS` sullo script del progetto (pnpm recente), lancia `pnpm approve-builds --all` e verifica che `pnpm-workspace.yaml` riporti `allowBuilds` per il progetto. Non serve altrimenti.
   Se lo script del lockfile stampa un `ERESOLVE` su `@angular/animations`, fissa nel `package.json` la sua versione esatta uguale a quella del core. Non serve altrimenti.

Non aggiungere dipendenze che non sono state chieste e che il progetto non usa.

### Angular: quello che fa fallire il primo run

Lo scaffold può arrivare con **Karma** o senza, a seconda della major e delle scelte della CLI: non assumerlo. Dopo lo scaffold controlla `package.json` e `angular.json`. Se il runner scelto è un altro e trovi `karma*`, `jasmine-core` o `@types/jasmine`, vanno rimosse quelle dipendenze e il target `test` da `angular.json`, altrimenti restano due runner in conflitto. Se non ce ne sono, questo passo non ha effetto e non va eseguito: un `rimuovi Karma` alla cieca su un progetto già pulito è solo rumore.

Con **Vitest** su Angular 20+, il target `test` usa il builder nativo `@angular/build:unit-test`: va lasciato, non rimosso, e la versione di Vitest da installare è quella dichiarata dalle peer di `@angular/build` della major in uso.

Con **Jest**, tre dettagli da verificare nel pacchetto installato invece che a memoria:

- il setup di `jest-preset-angular` 15+ è `import { setupZoneTestEnv } from 'jest-preset-angular/setup-env/zone'` seguito dalla chiamata, non il vecchio `jest-preset-angular/setup-jest`;
- `isolatedModules` va in `tsconfig.spec.json`, non fra le opzioni del transform (dove è deprecato);
- `jest.config.js` non può fare `require` di un `tsconfig.json` con commenti: leggi `tsconfig.app.json` o evita l'import se non ti serve `pathsToModuleNameMapper`.

`ng add` per il linter vuole la major allineata al workspace (`ng add angular-eslint@<major di @angular/core>`): la versione più recente non combacia e l'installazione fallisce.

## 4. Overlay del kit

Dopo lo scaffold, inizializza il repository git locale: gli hook del grafo richiedono un repository. Il remote non lo crei: lo dichiara l'utente.

Poi applica la skill `frontend-kit:init` sul progetto appena creato, **per intero**: Il `.graphifyignore` viene generato o integrato dalla lista `generated` della config, come descritto nel passo 6 di `frontend-kit:init`; stessa configurazione, stessa installazione (regole `CLAUDE.md`, script, lockfile, `.gitignore`, doctor, hook del grafo, primo grafo in background). Non chiedere di nuovo ciò che hai già chiesto al passo 1: i valori scelti lì vanno nella config così come sono, e i valori che lo scaffold rende certi (nome, framework, runner, `subprojects: ["."]`) si dichiarano senza domanda perché letti dal progetto appena creato.

## 5. Verifica finale

Il progetto generato deve superare, nell'ordine, con l'output reale riportato:

```
<lint>
<test>
<build>
```

Se uno dei tre fallisce, correggi prima di consegnare: un progetto generato che non passa i propri controlli non è consegnabile.

Dopo l'overlay, `configStatus` non deve riportare chiavi mancanti, e `/frontend-kit:doctor` non deve avere righe `missing` sui tool obbligatori. Il primo grafo può essere ancora in background: dillo, non aspettarlo per dichiarare finito.

Riassumi: cartella creata, preset, dipendenze aggiunte, esito dei tre comandi, stato di doctor, cosa resta da fare manualmente (per esempio la CA di `mkcert` o il remote git).
