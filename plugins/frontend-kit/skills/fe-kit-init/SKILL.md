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
| Runner di test | `jest`/`jest-preset-angular`, `vitest`, `karma` tra le devDependencies, più il file di config (`jest.config.js`, `vitest.config.ts`) |
| Soglia di coverage | `coverageThreshold` in `jest.config.js` o `coverage.thresholds` in `vitest.config.ts` |
| Comandi | script del `package.json`: `test`, `lint`, `build`, `start`, più eventuali `doc` e cache |
| i18n | cartella dei locale (`src/assets/i18n/`, `src/locales/`, `public/locales/`); il riferimento è il locale della lingua sorgente, deducibile dal `defaultLanguage`/`fallbackLang` nel codice o dalla lingua del progetto |
| Design system | prefisso ricorrente delle custom property negli SCSS: `grep -rhoE 'var\(--[a-z-]+' src --include=*.scss \| sort \| uniq -c \| sort -rn \| head` |
| Documentazione | cartella `documents/`, `docs/`; script di generazione tra gli script |
| Sottoprogetti | se la radice non ha `package.json` ma le sottocartelle sì, è un workspace multi-repo: elencale |
| Branch protetti | `git branch -r` per capire se il flusso usa `main`, `master` o `develop` |

Se un dato non è deducibile, chiedilo; non inventarlo e non metterci un default silenzioso.

## 2. Preset

Scegli il preset dalla combinazione framework + runner: `angular-jest`, `angular-vitest`. Per uno stack non coperto da un preset, usa comunque la configurazione rilevata e dichiara all'utente che le regole specifiche del framework non saranno applicate dagli hook (restano attive quelle generiche: ternari, graffe, segreti, comandi distruttivi, i18n, stili).

## 3. Proposta

Mostra all'utente, **prima** di scrivere:

- la configurazione rilevata, campo per campo, distinguendo ciò che hai letto dal progetto da ciò che stai assumendo;
- quali file creerai o modificherai.

Se `CLAUDE.md` esiste già, **non sovrascriverlo**: mostra cosa aggiungeresti e chiedi se integrare, sostituire o lasciare stare. Un `CLAUDE.md` scritto a mano contiene conoscenza che il template non ha.

Se `.claude/frontend-kit.json` esiste già, mostra il diff rispetto a quello che genereresti.

## 4. Scrittura

Dopo la conferma:

1. `.claude/frontend-kit.json` — parti dal preset in `${CLAUDE_PLUGIN_ROOT}/presets/<preset>/frontend-kit.json` e sovrascrivi i campi con i valori rilevati.
2. `CLAUDE.md` — da `${CLAUDE_PLUGIN_ROOT}/presets/CLAUDE.md.template`, sostituendo i segnaposto `{{...}}`. Le sezioni opzionali (`{{DESIGN_SYSTEM_SECTION}}`, `{{API_SPEC_RULE}}`, `{{EXTRA_COMMANDS}}`) si rimuovono se non applicabili: non lasciare segnaposto vuoti nel file finale.

Per `{{ARCHITECTURE}}` descrivi la struttura reale che hai letto (routing, cartelle principali, servizi trasversali), non una struttura generica. È la sezione che rende il `CLAUDE.md` utile.

Per `{{DESIGN_SYSTEM_SECTION}}`, se hai rilevato un prefisso di custom property, scrivi la regola di usarlo con fallback e di non hardcodare i valori che esistono come token.

## 5. Verifica

Dopo la scrittura, conferma che:

- `.claude/frontend-kit.json` è JSON valido;
- i comandi dichiarati esistono davvero tra gli script del `package.json`;
- la cartella i18n dichiarata esiste, se dichiarata.

Poi riassumi: file creati, preset scelto, cosa hai assunto e che la sessione va riavviata perché gli hook rileggano la configurazione.

Segnala infine che il kit porta con sé i server MCP `figma` e `atlassian` (da autenticare una volta per account) e che `/fe-kit-doctor` verifica gli strumenti esterni — `graphify`, `superpowers`, `claude-code-setup`. Non eseguirlo di tua iniziativa: è l'utente a decidere se installare software sulla propria macchina.
