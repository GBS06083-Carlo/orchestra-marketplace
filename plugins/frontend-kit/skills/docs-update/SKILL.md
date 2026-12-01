---
name: docs-update
description: Aggiorna JSDoc, specifica API e documentazione di architettura dopo una modifica di codice.
model: sonnet
---

# Docs update

Leggi `.claude/frontend-kit.json` per `docs.jsdoc`, `docs.dir`, `docs.generate`. Per un passaggio completo con scrittura dei documenti delega all'agente `docs-keeper`; questa skill è la procedura da seguire a fine modifica.

## 1. Cosa è cambiato

`git diff` per individuare metodi nuovi o modificati, cambi di payload o endpoint e cambi strutturali. Documenta solo ciò che è cambiato davvero.

## 2. JSDoc

Obbligatorio su ogni metodo nuovo o modificato, pubblico e privato:

```ts
/**
 * Scopo del metodo, in una frase.
 *
 * @param id Identificativo della risorsa.
 * @returns La risorsa, o null se non esiste.
 */
```

Per la logica di business complessa aggiungi il contesto che non si deduce dal codice: perché esiste quel ramo, quale vincolo esterno lo impone. Aggiorna il JSDoc esistente quando il comportamento cambia: un commento che descrive il comportamento vecchio è peggio di nessun commento.

Nessun altro commento di default: solo quando il WHY non è ovvio. Mai narrare il WHAT, mai riferirsi al task corrente.

## 3. Specifica API

Se il progetto ha una specifica formale (per esempio `swagger.yaml`), aggiornala quando cambiano endpoint, payload o obbligatorietà dei campi, e verifica che i tipi del codice le corrispondano. Se trovi una divergenza che non sei stato tu a introdurre, segnalala senza correggerla d'impulso.

## 4. Documentazione di architettura

Se `docs.dir` è configurato: elencalo con `ls` e leggi i documenti esistenti **prima** di scrivere, per aggiornare invece di duplicare. Aggiorna quando cambiano la struttura o la logica significativa, non per ogni modifica.

Per le analisi complesse, consulta prima questa cartella: spesso la risposta è già scritta.

## 5. Generazione

Se `docs.generate` è configurato, eseguilo dopo le modifiche e riporta l'esito reale.

## Regola trasversale

Documenta solo ciò che esiste nel codice. Verifica ogni riferimento a file, metodo o simbolo prima di citarlo: una documentazione che cita un simbolo inesistente è peggio di una documentazione mancante.
