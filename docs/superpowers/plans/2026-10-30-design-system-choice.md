# Scelta del design system (DLS / DS unico) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `fe-kit-new` e `fe-kit-init` trattano DLS e DS unico come due design system nominati con configurazione fissa, invece di chiedere un prefisso libero.

**Architecture:** Due nuovi file preset in `presets/design-system/` portano i valori fissi (pacchetto, prefisso, stili globali, assets, classe html). `fe-kit-new`/`fe-kit-init` in `SKILL.md` li consultano invece del flusso generico attuale quando il framework è Angular. Nessun hook cambia comportamento: `post-scss-lint.js` è già agnostico rispetto al valore di `styles.varPrefix` (prefisso fisso o `null`), quindi i nuovi preset si limitano a fornire il valore giusto.

**Tech Stack:** Node.js (script e harness di test esistenti del kit), Markdown (skill e preset).

**Spec:** `docs/superpowers/specs/2026-10-30-design-system-choice-design.md`

## Global Constraints

- DLS: pacchetto `@fabrick/orc-dls-library`, prefisso token fisso `--fbk-gbs-dls`, classe `fbk-gbs-dls` su `<html>`, stile globale `node_modules/@fabrick/orc-dls-library/src/styles/styles.scss`, assets glob `**/*` da `node_modules/@fabrick/orc-dls-library/src/assets` a `assets`.
- DS unico: pacchetto `@fabrick/component-library`, **nessun prefisso fisso** (token semantici: `--color-absolute-*`, `--palette-livery-*`, ecc.), quattro stili globali in quest'ordine: `lib/icons/style.css`, `lib/fonts/style.css`, `lib/variables/style.css`, `lib/component-library.css`.
- Il prefisso di DLS e l'assenza di prefisso di DS unico non sono mai richiesti allo sviluppatore: sono valori fissi dei preset.
- DLS e DS unico come opzioni nominate restano **solo Angular**; su altri framework si usa il flusso generico esistente ("design system esterno" con prefisso libero) o nessuno.
- Deduzione in `fe-kit-init`: `@fabrick/orc-dls-library` tra le dipendenze → DLS (anche se `@fabrick/component-library` compare a sua volta, essendo una dipendenza transitiva della DLS); solo `@fabrick/component-library` senza `@fabrick/orc-dls-library` → DS unico; nessuno dei due → comportamento invariato (chiedi, o grep del prefisso ricorrente come fallback generico).
- Nessun cambiamento di comportamento negli hook: `post-scss-lint.js` non va toccato, perché già gestisce correttamente sia un prefisso fisso sia `varPrefix: null`.

## Review Focus

- Un progetto esistente con **sia** `@fabrick/orc-dls-library` sia `@fabrick/component-library` tra le dipendenze dirette deve dedurre DLS, non DS unico (la DLS include il DS unico come dipendenza transitiva, ma può comparire anche diretta). → task 3.
- Scegliere **DS unico** in `fe-kit-new` non deve mai far comparire la domanda sul prefisso: è il regressione più probabile, perché oggi quella domanda è posta sempre. → task 2.
- Un progetto **non-Angular** non deve poter scegliere DLS o DS unico come opzioni nominate: solo "design system esterno generico" o "nessuno". → task 2.
- Un progetto con `.claude/frontend-kit.json` già esistente, con un `styles.varPrefix` personalizzato (né DLS né DS unico) e senza `styles.designSystem`, deve continuare a funzionare: il campo nuovo si aggiunge senza alterare un prefisso generico già configurato. → task 1 (regressione automatica) e task 3 (istruzioni di merge in `fe-kit-init`).
- Un progetto esistente senza nessuna delle due dipendenze ma con un prefisso proprio già in uso (caso "design system esterno generico") deve continuare a essere rilevato con il grep esistente, non trattato come "nessuno". → task 3.

---

### Task 1: Preset dei design system e campo di configurazione

**Files:**
- Create: `plugins/frontend-kit/presets/design-system/dls.json`
- Create: `plugins/frontend-kit/presets/design-system/ds-unico.json`
- Modify: `plugins/frontend-kit/scripts/lib.js` (`DEFAULTS.styles`)
- Modify: `plugins/frontend-kit/presets/angular/frontend-kit.json` (`styles`)
- Test: `plugins/frontend-kit/scripts/__tests__/run.js`

**Interfaces:**
- Produces: due file preset JSON con questa forma, consultata in prosa dalle skill nei task 2 e 3 (nessun codice li legge a runtime):
  ```json
  {
    "name": "dls",
    "package": "@fabrick/orc-dls-library",
    "angularOnly": true,
    "styles": {
      "varPrefix": "--fbk-gbs-dls",
      "requireFallback": true,
      "globalStyles": ["node_modules/@fabrick/orc-dls-library/src/styles/styles.scss"]
    },
    "assets": [{ "glob": "**/*", "input": "node_modules/@fabrick/orc-dls-library/src/assets", "output": "assets" }],
    "htmlRootClass": "fbk-gbs-dls"
  }
  ```
  ```json
  {
    "name": "ds-unico",
    "package": "@fabrick/component-library",
    "angularOnly": true,
    "styles": {
      "varPrefix": null,
      "requireFallback": false,
      "globalStyles": [
        "node_modules/@fabrick/component-library/lib/icons/style.css",
        "node_modules/@fabrick/component-library/lib/fonts/style.css",
        "node_modules/@fabrick/component-library/lib/variables/style.css",
        "node_modules/@fabrick/component-library/lib/component-library.css"
      ]
    },
    "assets": [],
    "htmlRootClass": null
  }
  ```
- Produces: `cfg.styles.designSystem` (valori `"dls"`, `"ds-unico"`, o `null`), letto da `config()` di `lib.js` come ogni altro campo di `styles` — nessuna nuova funzione, il `merge()` esistente lo propaga da solo.

- [ ] **Step 1: Scrivi il test che verifica i due preset**

In `run.js`, dopo i test esistenti di `post-scss-lint`, aggiungi:

```js
const PRESETS = path.resolve(SCRIPTS, 'presets', 'design-system');
const dls = JSON.parse(fs.readFileSync(path.join(PRESETS, 'dls.json'), 'utf8'));
const dsUnico = JSON.parse(fs.readFileSync(path.join(PRESETS, 'ds-unico.json'), 'utf8'));

check('preset dls: pacchetto e prefisso corretti', dls.package === '@fabrick/orc-dls-library' && dls.styles.varPrefix === '--fbk-gbs-dls' && dls.htmlRootClass === 'fbk-gbs-dls', `ottenuto ${JSON.stringify(dls)}`);
check('preset ds-unico: pacchetto corretto e nessun prefisso', dsUnico.package === '@fabrick/component-library' && dsUnico.styles.varPrefix === null && dsUnico.styles.globalStyles.length === 4, `ottenuto ${JSON.stringify(dsUnico)}`);
```

Nota: `SCRIPTS` è già definito in cima al file come `path.resolve(__dirname, '..')`, quindi `presets/` è una cartella sorella di `__tests__/`.

- [ ] **Step 2: Esegui l'harness e verifica il fallimento**

Run: `node plugins/frontend-kit/scripts/__tests__/run.js`
Expected: FAIL su entrambi i check appena aggiunti (i file non esistono ancora), il resto della suite resta verde.

- [ ] **Step 3: Crea i due file preset**

Scrivi `plugins/frontend-kit/presets/design-system/dls.json` e `.../ds-unico.json` esattamente con il contenuto riportato nel blocco "Produces" sopra.

- [ ] **Step 4: Aggiungi il campo `designSystem` allo schema**

In `plugins/frontend-kit/scripts/lib.js`, `DEFAULTS.styles` diventa `{ varPrefix: null, requireFallback: true, designSystem: null }`.
In `plugins/frontend-kit/presets/angular/frontend-kit.json`, il blocco `styles` diventa `{ "varPrefix": null, "requireFallback": true, "designSystem": null }`.

- [ ] **Step 5: Esegui l'harness e verifica il successo**

Run: `node plugins/frontend-kit/scripts/__tests__/run.js`
Expected: PASS su tutti i check, incluso i due nuovi.

- [ ] **Step 6: Blocca con un test di caratterizzazione il comportamento già corretto di `post-scss-lint.js`**

Aggiungi, usando gli helper esistenti (`writeConfig`, `warns`, `allows`, `edit`) un blocco che riconfigura temporaneamente il progetto di test con `styles: { varPrefix: '--fbk-gbs-dls', requireFallback: true, designSystem: 'dls' }` e verifica:

```js
warns('post-scss (dls): var senza fallback segnalata con il prefisso fisso', 'post-scss-lint.js', edit('src/dls-a.scss', '.x { padding: var(--fbk-gbs-dls-spacing-large); }\n'), 'senza fallback');
warns('post-scss (dls): hex hardcoded segnalato con il prefisso fisso', 'post-scss-lint.js', edit('src/dls-b.scss', '.x { color: #112233; }\n'), 'var(--fbk-gbs-dls*)');
```

poi riconfigura con `styles: { varPrefix: null, requireFallback: false, designSystem: 'ds-unico' }` e verifica:

```js
allows('post-scss (ds-unico): var senza fallback permessa, nessun prefisso fisso', 'post-scss-lint.js', edit('src/dsu-a.scss', '.x { padding: var(--color-absolute-white); }\n'));
warns('post-scss (ds-unico): hex hardcoded comunque segnalato', 'post-scss-lint.js', edit('src/dsu-b.scss', '.x { color: #112233; }\n'), 'token del design system');
```

Questi test documentano il contratto usato dai preset; non richiedono modifiche a `post-scss-lint.js`, che li supporta già tramite `cfg.styles.varPrefix`.

- [ ] **Step 7: Esegui l'harness completo**

Run: `node plugins/frontend-kit/scripts/__tests__/run.js`
Expected: PASS, nessuna regressione sui test preesistenti.

- [ ] **Step 8: Commit**

```bash
git add plugins/frontend-kit/presets/design-system/dls.json plugins/frontend-kit/presets/design-system/ds-unico.json plugins/frontend-kit/scripts/lib.js plugins/frontend-kit/presets/angular/frontend-kit.json plugins/frontend-kit/scripts/__tests__/run.js
git commit -m "feat: aggiungi preset DLS e DS unico con prefisso fisso"
```

---

### Task 2: `fe-kit-new` — scelta del design system e configurazione

**Files:**
- Modify: `plugins/frontend-kit/skills/fe-kit-new/SKILL.md`

**Interfaces:**
- Consumes: i due preset creati nel Task 1 (`presets/design-system/dls.json`, `.../ds-unico.json`), letti come dati di riferimento dalla skill al momento di generare il progetto.

- [ ] **Step 1: Sostituisci la domanda generica sul design system (riga 18)**

La riga attuale:

> `- se serve un design system esterno e con quale prefisso di token;`

diventa una scelta a quattro vie, posta **solo quando il framework è Angular**: nessuno / DLS / DS unico / un design system esterno generico (quest'ultimo mantiene la domanda sul prefisso libero, comportamento invariato). Per un framework diverso da Angular, va dichiarato esplicitamente che DLS e DS unico non sono disponibili come opzioni nominate: restano solo "nessuno" o "esterno generico".

- [ ] **Step 2: Aggiungi il passaggio di configurazione per DLS/DS unico nel passo 3**

Nella sezione "3. Configurazione" (dopo il punto 3, i18n, o come nuovo punto numerato), aggiungi le istruzioni: se lo sviluppatore ha scelto DLS o DS unico, applica i valori del preset corrispondente **senza chiedere né dedurre il prefisso**:
- installa la dipendenza (`package` del preset);
- aggiungi gli stili globali del preset (`styles.globalStyles`) ad `angular.json`, nell'ordine dato;
- se il preset ha `assets` non vuoto (solo DLS), aggiungi quella voce agli assets di `angular.json`;
- se il preset ha `htmlRootClass` non nullo (solo DLS), aggiungi quella classe al tag `<html>` di `src/index.html`;
- scrivi `styles.varPrefix`, `styles.requireFallback` e `styles.designSystem` (`"dls"` o `"ds-unico"`) in `.claude/frontend-kit.json` con i valori del preset, non con valori chiesti allo sviluppatore.

Specifica esplicitamente: per DS unico, `styles.varPrefix` resta `null` — questo non è un "non ancora configurato", è il valore corretto perché quel design system non ha un prefisso unico.

- [ ] **Step 3: Verifica per lettura**

```bash
grep -n "DLS\|DS unico\|design system" plugins/frontend-kit/skills/fe-kit-new/SKILL.md
```

Conferma che: la domanda sul prefisso libero compare solo per il caso "esterno generico"; il caso "DS unico" non menziona mai una domanda sul prefisso; il caso non-Angular esclude esplicitamente DLS e DS unico come opzioni.

- [ ] **Step 4: Commit**

```bash
git add plugins/frontend-kit/skills/fe-kit-new/SKILL.md
git commit -m "docs(fe-kit-new): scelta nominata tra DLS, DS unico e design system esterno"
```

---

### Task 3: `fe-kit-init` — deduzione dalle dipendenze e sezione CLAUDE.md

**Files:**
- Modify: `plugins/frontend-kit/skills/fe-kit-init/SKILL.md`

- [ ] **Step 1: Sostituisci la riga di rilevamento "Design system" nella tabella del passo 1 (riga 26)**

La riga attuale:

> `| Design system | prefisso ricorrente delle custom property negli SCSS: ... |`

diventa una deduzione per dipendenza, in quest'ordine:
1. `@fabrick/orc-dls-library` tra le dipendenze del `package.json` (dirette, a qualunque livello del workspace se multi-repo) → DLS, prefisso `--fbk-gbs-dls`, indipendentemente dalla presenza di `@fabrick/component-library` (la DLS lo include come dipendenza transitiva, e può comparire anche come diretta).
2. altrimenti, `@fabrick/component-library` tra le dipendenze senza `@fabrick/orc-dls-library` → DS unico, nessun prefisso fisso.
3. altrimenti, fallback al comportamento attuale: grep del prefisso ricorrente delle custom property SCSS, per il caso "design system esterno generico con un proprio prefisso".
4. se nemmeno il grep trova un prefisso ricorrente, nessun design system rilevato: lascia `styles.designSystem: null` e `styles.varPrefix: null`, senza chiederlo (comportamento invariato — un progetto esistente senza design system non ne ha bisogno).

- [ ] **Step 2: Aggiorna la guida per `{{DESIGN_SYSTEM_SECTION}}` (riga 94)**

La riga attuale ("se hai rilevato un prefisso... scrivi la regola di usarlo con fallback") si estende per i tre casi:
- **DLS rilevata**: regola che cita il prefisso `--fbk-gbs-dls`, il fallback obbligatorio, e il fatto che i componenti disponibili sono quelli di `@fabrick/orc-dls-library`.
- **DS unico rilevato**: regola che spiega che i componenti sono web component (`<fbk-button>`, `<fbk-input>`, ecc.), che i token non hanno un prefisso unico (sono nomi semantici come `--color-absolute-*`), e di preferire comunque un token esistente a un valore hardcoded quando ce n'è uno.
- **prefisso generico rilevato** (comportamento attuale, invariato): regola di usare quel prefisso con fallback.

Se nessuno dei tre casi si applica, la sezione resta omessa come oggi.

- [ ] **Step 3: Verifica per lettura**

```bash
grep -n "orc-dls-library\|component-library\|fbk-gbs-dls\|DESIGN_SYSTEM_SECTION" plugins/frontend-kit/skills/fe-kit-init/SKILL.md
```

Conferma che la deduzione per dipendenza precede il fallback a grep, e che i tre casi della sezione CLAUDE.md sono tutti coperti.

- [ ] **Step 4: Commit**

```bash
git add plugins/frontend-kit/skills/fe-kit-init/SKILL.md
git commit -m "docs(fe-kit-init): deduci DLS/DS unico dalle dipendenze invece del prefisso grezzo"
```

---

### Task 4: Documentazione del nuovo campo in README

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Aggiorna la riga della tabella di configurazione (riga 49)**

La riga attuale:

> `| \`styles.varPrefix\`, \`styles.requireFallback\` | prefisso dei token del design system; con \`requireFallback\` ogni \`var()\` deve avere un fallback |`

diventa due righe (o una riga estesa) che aggiungono `styles.designSystem` (`"dls"`, `"ds-unico"` o `null`) e spiegano che per `"dls"` e `"ds-unico"` il prefisso è fisso e viene dal preset in `presets/design-system/`, non da una scelta libera; il flusso con prefisso libero resta per `designSystem: null` con un design system esterno generico.

- [ ] **Step 2: Verifica per lettura**

```bash
grep -n "designSystem\|design-system" README.md
```

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: documenta styles.designSystem nel README"
```
