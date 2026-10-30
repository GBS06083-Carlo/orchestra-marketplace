# Scelta del design system (DLS / DS unico) in fe-kit-new e fe-kit-init

## Intento e perché

Oggi il kit tratta "design system" come un concetto generico: in `fe-kit-new` chiede
"serve un design system esterno e con quale prefisso di token", e in `fe-kit-init`
deduce un prefisso grezzo grep-ando le custom property SCSS più frequenti. Questo
non riflette la realtà aziendale: esistono due design system nominati e concreti,
entrambi pubblicati come pacchetti interni:

- **DLS** (`@fabrick/orc-dls-library`): usato sui progetti Orchestra. Angular-only
  (dipende da Angular Material, ng-bootstrap, bootstrap). Include al suo interno il
  DS unico come dipendenza transitiva.
- **DS unico** (`@fabrick/component-library`): usato sui progetti non-Orchestra.
  Framework-agnostic: i componenti sono web component (`<fbk-button>`,
  `<fbk-input>`, `<fbk-select>`, ...).

Il kit deve smettere di chiedere un prefisso libero e trattare questi due design
system come opzioni nominate con configurazione fissa, riservando il flusso
generico solo al caso "altro design system esterno, non DLS né DS unico".

## Goal

- Lo sviluppatore che genera un progetto nuovo (`fe-kit-new`) sceglie tra: nessun
  design system, DLS, DS unico, o un design system esterno generico (comportamento
  attuale invariato per quest'ultimo caso).
- Se il progetto esiste già (`fe-kit-init`), il kit **deduce** quale dei due è in
  uso dalle dipendenze del `package.json`, senza chiedere.
- Quando il design system scelto o dedotto è DLS o DS unico, il prefisso dei token
  e i passaggi di installazione sono **fissi**, mai chiesti allo sviluppatore.

## Non-goal

- Supporto ad altri framework (React, Vue, Svelte) per DS unico. Resta solo
  Angular per ora, anche se l'architettura a web component di DS unico lo
  renderebbe tecnicamente possibile: si estenderà se e quando servirà.
- Automatizzare l'integrazione di componenti specifici di progetto che si
  appoggiano a DLS (es. `axerve-lib`, `LIBRARY_THEMES`): sono extra applicativi,
  non fanno parte del setup base del design system.

## Anti-goal

- Non deve diventare possibile, per DLS o DS unico, specificare un prefisso
  diverso da quello corretto: sarebbe un valore sbagliato che rompe lo stile.
- Non introdurre un prefisso unico fittizio per DS unico: i suoi token non ne
  hanno uno (sono nomi semantici come `--color-absolute-*`, `--palette-livery-*`,
  `--buttons-and-links-*`), e forzarlo in un pattern a prefisso singolo
  produrrebbe un lint sbagliato.

## Fatti verificati (constraint)

Verificati su `orchestra/acceptancecheckoutwebapp` (consumer DLS) e
`axthreedssimulatorservice-webapp` (consumer DS unico):

**DLS**
- dipendenza: `@fabrick/orc-dls-library`
- stile globale: `node_modules/@fabrick/orc-dls-library/src/styles/styles.scss`
- assets: glob `**/*` da `node_modules/@fabrick/orc-dls-library/src/assets` →
  output `./assets`
- classe `fbk-gbs-dls` sul tag `<html>` di `index.html`
- prefisso token fisso: `--fbk-gbs-dls`

**DS unico**
- dipendenza: `@fabrick/component-library`
- quattro stili globali, in quest'ordine:
  `lib/icons/style.css`, `lib/fonts/style.css`, `lib/variables/style.css`,
  `lib/component-library.css`
- componenti come web component (`<fbk-button>`, `<fbk-input>`,
  `<fbk-input-password>`, `<fbk-page-frame>`, `<fbk-select>`, ...)
- nessun prefisso token unico: la regola di lint per DS unico richiede un
  qualsiasi `var(--...)` con fallback al posto di un hex hardcoded, non un
  prefisso specifico

**Deduzione per `fe-kit-init`** (decisa in conversazione):
- `@fabrick/orc-dls-library` tra le dipendenze → DLS
- `@fabrick/component-library` tra le dipendenze, **senza** `@fabrick/orc-dls-library`
  → DS unico
- nessuno dei due → chiedi allo sviluppatore (comportamento invariato per il caso
  "nessun design system" o "design system esterno generico")

## Cosa cambia nel kit (per il builder)

1. **`fe-kit-new/SKILL.md`, passo 1**: sostituire la riga "se serve un design
   system esterno e con quale prefisso di token" con una scelta a quattro vie:
   nessuno / DLS / DS unico / altro esterno (quest'ultimo mantiene la domanda
   libera sul prefisso, comportamento attuale). Solo per "altro esterno" si
   continua a chiedere il prefisso.

2. **Preset per DLS e DS unico**: introdurre due preset con i valori fissi sopra
   elencati (dipendenza, stili globali, assets, classe html, prefisso o assenza di
   prefisso), nello stesso spirito dei preset di framework già esistenti in
   `presets/<framework>/`. Il builder decide dove posizionarli coerentemente con
   la struttura attuale di `presets/`.

3. **`fe-kit-new/SKILL.md`, passo 3 (configurazione)**: quando lo sviluppatore
   sceglie DLS o DS unico, applicare il preset corrispondente invece del flusso
   generico — installare la dipendenza, configurare gli stili globali in
   `angular.json`, e per DLS aggiungere anche l'assets glob e la classe
   `fbk-gbs-dls` su `<html>`.

4. **`fe-kit-init/SKILL.md`, passo 1 (rilevamento)**: sostituire la riga attuale
   sul "prefisso ricorrente delle custom property" con la deduzione per
   dipendenza descritta sopra. Mantenere il grep sul prefisso ricorrente solo
   come fallback per il caso "design system esterno generico" (né DLS né DS
   unico rilevati, ma uno stile con un prefisso esiste comunque).

5. **`post-scss-lint.js`**: la regola "colore hex hardcoded" deve sapere se il
   progetto ha un prefisso fisso (DLS, o un design system generico con prefisso
   dichiarato) o nessun prefisso fisso (DS unico): nel primo caso richiede
   `var(<prefisso>*)`, nel secondo un qualsiasi `var(--...)`. Verificare come
   oggi `frontend-kit.json` esprime `styles.varPrefix` e se basta lasciarlo
   `null` per il caso "nessun prefisso fisso", o se serve un valore esplicito
   tipo `"none"` per distinguerlo da "non ancora configurato".

6. **`CLAUDE.md.template`, sezione `{{DESIGN_SYSTEM_SECTION}}`**: deve poter
   esprimere entrambi i casi (prefisso fisso vs nessun prefisso fisso) nella
   regola scritta per lo sviluppatore che userà il progetto generato.

## Lasciato al builder

- Dove esattamente posizionare i due nuovi preset nella struttura di `presets/`
  (file singoli, o una sottocartella `presets/design-system/`).
- La forma esatta del campo in `frontend-kit.json` che distingue "DLS",
  "DS unico", "esterno generico con prefisso X" e "nessuno" — purché resti
  leggibile da `post-scss-lint.js` e dal template di `CLAUDE.md`.
- Testo esatto delle voci di scelta mostrate allo sviluppatore in `fe-kit-new`.
