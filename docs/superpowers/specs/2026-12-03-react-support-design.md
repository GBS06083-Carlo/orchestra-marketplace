# Supporto a React nel kit

## Intento

Altri colleghi usano React e il kit sa adottare solo progetti Angular: oggi un
progetto React riceve solo le regole generiche. L'obiettivo è che
`/frontend-kit:init` innesti il kit su un progetto React esistente con regole,
hook e `CLAUDE.md` coerenti con lo stack.

Nessun progetto specifico: è un supporto di piattaforma.

## Cosa è emerso dai dati

Letti i `package.json` del gruppo GitLab `components/fabrick-it` (43 progetti, 50
file con React):

- React 16: 12, 17: 2, 18: 20, 19: 15. Le regole versionate sono quindi
  essenziali: React 16 è ancora diffuso e vietargli un'API legittima sarebbe un
  falso positivo.
- Vite quasi ovunque (6–8). Vitest molto più usato di Jest (8 contro 2).
- Next.js in 6 file (15 e 16), i18next in circa 22.
- Vue: nessun riscontro nel gruppo.

## Obiettivi

- `init` rileva React e la sua major, e produce `.claude/frontend-kit.json` e
  `CLAUDE.md` senza residui Angular.
- Gli hook applicano regole React **versionate**: con una major dichiarata
  tacciono su ciò che non vale per quella versione. Versioni garantite: da 16
  a 19.
- Un progetto che usa `@fabrick/react-component-library` riceve la regola del
  design system con la dicitura React (vedi Design).
- Coverage di `scripts/` resta al 95% o più, su macOS/Linux.

## Non obiettivi

- Vue (si aggiunge dopo come altra voce della stessa mappa).
- Regole specifiche di Next.js (App Router, Server Components): un progetto Next
  è rilevato come `react`, senza preset proprio.
- Scaffold in `/frontend-kit:new` per React (richiede di scegliere Vite, Next,
  ecc., una decisione di team).
- React Native. Refactor ad adapter: resta rimandato al mobile.

## Anti-obiettivo

Una regola che segnala come errore un'API legittima per la major dichiarata, o
che duplica ciò che ESLint (`react-hooks`, `jsx-a11y`) già fa meglio.

## Approcci considerati

1. **Mappa di regole per framework** (scelto). Il blocco Angular di
   `post-edit-lint.js` diventa una voce di una mappa `framework → regole`,
   come chiede lo strategy pattern del progetto. Cambia poco e i test
   esistenti restano la rete di sicurezza.
2. Adapter completo per stack: giusto per il mobile, prematuro con due soli
   stack web simili.

Ambito: solo adozione con `init` nella prima versione.

## Design

- **`lib.js`**: `ANGULAR_SINCE` diventa `FRAMEWORK_SINCE`, una mappa per
  framework (`angular`, `react`). `isAngular()` resta; si aggiunge un helper
  generico per il nome del framework. `atLeast` non cambia.
- **`post-edit-lint.js`**: le regole per framework diventano una mappa
  `nome → funzione di riga`; Angular conserva le sue tre regole (`constructor`,
  `allowSignalWrites`, `isDevMode`) e React ne guadagna di versionate, limitate
  a API rimosse o sostituite. Candidate, da verificare sulla documentazione
  ufficiale prima di scriverle: `ReactDOM.render` (rimosso in 19, sostituito da
  `createRoot` dalla 18), `propTypes` e `defaultProps` su componenti funzione
  (rimossi in 19), `useFormState` (rinominato `useActionState` in 19).
  Le regole sugli hook restano a ESLint.
- **`presets/react/`**: `frontend-kit.json` (stessa forma di quello Angular,
  `framework.name: "react"`, runner da rilevare) e `rules.md` con le regole
  per soglia di versione, nello stesso formato di `presets/angular/rules.md`.
  `rules.md` contiene **solo fatti verificabili e versionati** (API rimosse o
  sostituite per major, da 16 a 19). Le scelte di team (stato condiviso,
  caricamento dati, mock HTTP, stile dei componenti, politica di
  `useMemo`/`useCallback`) non si scrivono: `init` le chiede al progetto come
  già fa per i branch protetti, oppure restano fuori dichiarandolo.
- **Design system**: `@fabrick/react-component-library` (letta nel GitLab
  aziendale, v0.31.9) è un **wrapper React** dei web component di
  `@fabrick/component-library` tramite `@lit/react`: non è un design system a
  sé. Chi la usa ha `@fabrick/component-library` come peer dependency, quindi
  il rilevamento esistente lo classifica già come **DS unico** e non serve una
  nuova categoria. Cambia la dicitura della regola: componenti `Fbk*` importati
  dal wrapper invece dei tag `<fbk-*>`, eventi custom come prop `onXxx` in
  camelCase, e i quattro fogli di stile (`icons`, `fonts`, `variables`,
  `style`) caricati da `@fabrick/component-library/lib/`. Si aggiunge in
  `init` la distinzione «con wrapper React» e la variante di testo; nessuna
  nuova voce di rilevamento.
- **`CLAUDE.md.template`**: la sezione Testing cita `TestBed`,
  `HttpTestingController` e `fakeAsync`, e la riga sui template inline è
  Angular. Si spostano nei preset del framework (la riga sui template inline è
  già in `presets/angular/rules.md`, quindi esce dal template), e quella
  Testing diventa un segnaposto riempito dal preset. Il preset React porta
  React Testing Library (`render`, `screen`, `userEvent`) e un mock HTTP
  generico, senza inventare una libreria.
- **`skills/init/SKILL.md`**: la domanda sulla libreria i18n è formulata per
  Angular (`@angular/localize` o runtime). Per React si rileva la libreria dal
  `package.json` (es. `react-i18next`) e non si chiede.
- **`skills/accessibility-check` e agente `a11y-i18n-auditor`**: una riga che
  dice di controllare anche JSX (`htmlFor`, `aria-*`, `alt`), senza nuovi
  strumenti.
- **`doctor.js`**: il messaggio d'esempio cita `allowSignalWrites`; si rende
  neutro rispetto al framework.
- **Test** (`node:test`, in `scripts/__tests__/unit/`): ogni nuova regola con
  caso positivo, negativo e gating di versione; `lib` per la mappa; hook
  lanciati come processi figli con JSON su stdin; validità dei due preset.

## Già verificato

`isSpec` riconosce già `.test.tsx`; la parità i18n è generica (JSON per locale in
`i18n.dir`) e vale per react-i18next senza modifiche; `testCommandPattern`
aggiunge `ng test` solo per Angular.

## Lasciato a chi costruisce

- La lista esatta delle regole React lintabili, verificata sulla documentazione
  ufficiale (le candidate sopra sono una proposta, non una decisione).
- Il testo di `presets/react/rules.md`, limitato ai fatti versionati; i
  colleghi che usano React lo rivedono comunque prima della release.
- Se `@fabrick/orc-dls-library` (DLS) ha un wrapper React: non verificato, la
  libreria letta non lo cita. Fuori ambito finché non emerge un progetto.
- Se un test esistente asserisce il testo Angular della sezione Testing del
  template.

## Scelte mie, da correggere

- Solo `init`, niente `new`.
- Le regole React sono limitate ad API rimosse o sostituite per versione.
- Versioni 16–19 tutte coperte: le regole di 18 e 19 si accendono solo se la
  major dichiarata le raggiunge (come `atLeast`).
- Next.js rilevato come `react`, senza preset.
- Nessuna nuova dipendenza.
