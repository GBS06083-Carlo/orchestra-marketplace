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
| Soglia di coverage | `coverageThreshold` in `jest.config.js` o `coverage.thresholds` in `vitest.config.ts` |
| Comandi | script del `package.json`: `test`, `lint`, `build`, `start`, più eventuali `doc` e cache |
| i18n: cartella | dei locale (`src/assets/i18n/`, `src/locales/`, `public/locales/`) |
| i18n: **riferimento** | il locale in cui il team **scrive** le chiavi, non una traduzione. Cercalo in quest'ordine: `fallbackLang`/`defaultLanguage`/`setDefaultLang` negli environment e nel bootstrap i18n; poi il locale con più chiavi (la sorgente è di norma la più completa). **Non dedurlo dalla lingua più diffusa né da una convenzione**: `en-GB` e `en-US` possono essere entrambi presenti come lingue di destinazione, senza che nessuno dei due sia la sorgente. Se resta ambiguo, chiedi: un riferimento sbagliato inverte "mancanti" e "in più" in ogni confronto |
| Design system | prefisso ricorrente delle custom property negli SCSS: `grep -rhoE 'var\(--[a-z-]+' src --include=*.scss \| sort \| uniq -c \| sort -rn \| head` |
| Documentazione | cartella `documents/`, `docs/`; script di generazione tra gli script |
| Sottoprogetti | se la radice non ha `package.json` ma le sottocartelle sì, è un workspace multi-repo: elencale |
| Branch protetti | `git branch -r` per capire se il flusso usa `main`, `master` o `develop` |

Se un dato non è deducibile, chiedilo; non inventarlo e non metterci un default silenzioso.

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
- quali file creerai o modificherai.

Se `CLAUDE.md` esiste già, **non sovrascriverlo**: mostra cosa aggiungeresti e chiedi se integrare, sostituire o lasciare stare. Un `CLAUDE.md` scritto a mano contiene conoscenza che il template non ha.

Se `.claude/frontend-kit.json` esiste già, mostra il diff rispetto a quello che genereresti.

## 4. Scrittura

Dopo la conferma:

1. `.claude/frontend-kit.json` — parti dal preset in `${CLAUDE_PLUGIN_ROOT}/presets/<framework>/frontend-kit.json` e sovrascrivi i campi con i valori rilevati, versione e runner inclusi.
2. `CLAUDE.md` — da `${CLAUDE_PLUGIN_ROOT}/presets/CLAUDE.md.template`, sostituendo i segnaposto `{{...}}`. Le sezioni opzionali (`{{FRAMEWORK_SECTION}}`, `{{DESIGN_SYSTEM_SECTION}}`, `{{API_SPEC_RULE}}`, `{{EXTRA_COMMANDS}}`) si rimuovono se non applicabili: non lasciare segnaposto vuoti nel file finale.

Per `{{FRAMEWORK_SECTION}}` su Angular, leggi `${CLAUDE_PLUGIN_ROOT}/presets/angular/rules.md`: contiene le regole raggruppate per soglia di versione. Includi **solo** quelle che la major rilevata raggiunge, senza intestazioni di soglia nel file finale. Per uno stack non-Angular rimuovi la sezione e rivedi le regole di Testing che citano `TestBed` e `HttpTestingController`.

Per `{{ARCHITECTURE}}` descrivi la struttura reale che hai letto (routing, cartelle principali, servizi trasversali), non una struttura generica. È la sezione che rende il `CLAUDE.md` utile.

Per `{{DESIGN_SYSTEM_SECTION}}`, se hai rilevato un prefisso di custom property, scrivi la regola di usarlo con fallback e di non hardcodare i valori che esistono come token.

## 5. Verifica

Dopo la scrittura, conferma che:

- `.claude/frontend-kit.json` è JSON valido;
- i comandi dichiarati esistono davvero tra gli script del `package.json`;
- la cartella i18n dichiarata esiste, se dichiarata.

Poi riassumi: file creati, preset scelto, cosa hai assunto e che la sessione va riavviata perché gli hook rileggano la configurazione.

Segnala infine che il kit porta con sé i server MCP `figma` e `atlassian` (da autenticare una volta per account) e che `/fe-kit-doctor` verifica gli strumenti esterni — `graphify`, `superpowers`, `claude-code-setup`. Non eseguirlo di tua iniziativa: è l'utente a decidere se installare software sulla propria macchina.
