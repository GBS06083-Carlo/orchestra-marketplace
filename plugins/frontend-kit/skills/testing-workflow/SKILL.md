---
name: testing-workflow
description: Esecuzione dei test con verifica della coverage e gestione della cache. Da usare quando si lanciano i test, si indaga un fallimento o si verifica la soglia di coverage.
model: haiku
---

# Testing workflow

Leggi prima `.claude/frontend-kit.json`: `test.runner`, `test.command`, `test.threshold`, `test.clearCache`, `packageManager`, `subprojects`. I comandi sotto usano quei valori; nella sezione di esempio sono scritti con `pnpm` e Jest, sostituiscili con i tuoi.

Se `subprojects` contiene più voci, esegui i comandi nella cartella del sottoprogetto interessato, uno alla volta.

## Vincoli di esecuzione

- Un comando per volta: attendi l'exit code prima del successivo.
- Mai test concorrenti, mai in background con `&`, mai grep o tail dell'output mentre la suite gira.
- Timeout di almeno 5 minuti per i test, 2 minuti per le build.

## Suite completa

```
<test.command>
```

Esegue tutti i test, genera il report di coverage e fallisce se una soglia scende sotto `test.threshold`.

## Test mirato

Le soglie di coverage sono globali: un run parziale le violerebbe sempre. Disattiva la coverage sul run mirato.

```
<test.command> -- <pattern> --coverage=false          # Jest
<test.command> -- <pattern> --coverage.enabled=false  # Vitest
```

Se il comando di test del progetto passa da uno script proprio che ignora gli argomenti, usa il binario del runner direttamente e dillo nell'output.

## Cache

Se i test "non vengono trovati" o il comportamento è incoerente, ed è definito `test.clearCache`:

```
<test.clearCache>
```

Poi rilancia la suite.

## Ordine dopo una modifica

1. Test del file o componente toccato, con coverage disattivata.
2. Test della feature correlata, per intercettare regressioni vicine.
3. Suite completa, che è l'unico run che verifica davvero le soglie.

## Politica di coverage

Tutte le metriche (branches, functions, lines, statements) devono restare al di sopra di `test.threshold`. Se la coverage scende, aggiungi i test sui percorsi scoperti **prima** di committare: non abbassare la soglia.

Copri sempre il percorso di successo e quello di errore, tutti i rami, lo stato reattivo e, dove presenti, le operazioni HTTP, l'error mapping, i flussi di autenticazione, gli interceptor, le guard e le utility.

## Politica di mocking

- Mocka **solo** le dipendenze esterne: HTTP, API del browser, SDK di terze parti.
- Non mockare mai la logica di business sotto test, né per saltare un calcolo.
- Asserisci il comportamento reale, non che un mock sia stato chiamato.

## Scenari

**Nuova funzionalità**: scrivi i test, implementa, test mirato, poi suite completa.
**Bug fix**: prima il test che riproduce il bug, poi la correzione, poi verifica che il test passi, poi suite completa.
**Refactor**: suite verde prima di toccare, refactor, test dell'area, suite completa.

## Debug di un test che fallisce

1. Leggi il messaggio di errore per intero.
2. Rilancia una volta per escludere un test instabile.
3. Pulisci la cache e rilancia solo quel test.
4. Leggi test e implementazione insieme: spesso l'errore è nell'aspettativa, non nel codice.
5. Riporta il fallimento fedelmente, con l'output: mai dichiarare verde una suite rossa.
