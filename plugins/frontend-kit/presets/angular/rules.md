# Regole Angular, per soglia di versione

Blocco da inserire al posto di `{{FRAMEWORK_SECTION}}` nel `CLAUDE.md` di un
progetto Angular. Ogni voce porta la major da cui è valida: includi **solo**
quelle che la versione dichiarata in `.claude/frontend-kit.json` raggiunge.

Prescrivere un'API che non esiste ancora, o vietarne una ancora legittima, è
peggio che tacere: chi legge il `CLAUDE.md` non ha modo di sapere che la regola
non si applica al suo progetto.

Per un progetto di un altro framework `{{FRAMEWORK_SECTION}}` viene da
`presets/<framework>/rules.md`, o si rimuove del tutto insieme al titolo se
quel framework non ha un preset. Le regole di Testing specifiche di Angular
stanno in `presets/angular/testing.md`, non nel template.

---

## Sempre (qualsiasi major)

### Angular
- Usa `inject()`, mai l'iniezione nel costruttore, servizi inclusi.
- Mai avvolgere `isDevMode()` in un helper: il tree-shaking di Angular riconosce solo il pattern diretto `if (isDevMode()) { ... }`, quindi un wrapper spedisce in produzione il codice di sviluppo.
- Niente template inline nei file TypeScript dei componenti: usa file HTML separati.
- Preferisci l'iniezione di un servizio a `@Input`/`@Output` quando lo stato di business è condiviso. `@Input`/`@Output` restano la scelta giusta per i componenti di presentazione, quelli riusabili generici, il passaggio di un valore a un solo livello e la configurazione di un componente.
- Centralizza la logica ripetuta (error mapping, traduzione) in helper `protected` delle classi base.

## Da Angular 16

- Signals: deriva con `computed()`. Per fare da ponte su un observable usa `toSignal(obs.pipe(distinctUntilChanged()), { initialValue })` più un `computed()` che lo legge; evita `subscribe` per settare un signal.
- Preferisci `signal.update()` a `set()` quando il nuovo valore dipende dal precedente.

## Da Angular 17

- Control flow (`@if`, `@for`, `@switch`) al posto delle direttive strutturali: non avvolgere `@if` in un div sempre presente. Metti `role` e gli attributi di accessibilità sull'elemento condizionale stesso, così non resta un nodo DOM vuoto quando la condizione è falsa.
- `@for` richiede `track`: usa l'identificatore stabile dell'elemento, non l'indice, salvo liste puramente posizionali.

## Da Angular 18

- `model()` per il two-way binding, al posto della coppia `@Input`/`@Output` con suffisso `Change`.

## Da Angular 19

- **`allowSignalWrites` non esiste più**: è stato rimosso. Scrivere un signal dentro `effect` non richiede più alcun flag, ma resta un odore di design — chiediti se non serva un `computed()` o un `linkedSignal()`.
- `linkedSignal()` per lo stato derivato ma scrivibile (un valore che segue una sorgente finché l'utente non lo sovrascrive).
- `resource()` per il caricamento asincrono: espone `value()`, `isLoading()`, `error()`.

> Su Angular 18 e precedenti, `{ allowSignalWrites: true }` è invece l'opzione
> corretta e documentata per scrivere un signal dentro un `effect`: non
> segnalarla come errore.

## Da Angular 20

- Il runner di test può essere Vitest tramite il builder nativo `@angular/build:unit-test`, senza AnalogJS. La versione di Vitest richiesta è dichiarata dalle `peerDependencies` di `@angular/build` della major in uso: leggila, non assumerla.
