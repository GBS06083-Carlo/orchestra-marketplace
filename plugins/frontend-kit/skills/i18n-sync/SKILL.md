---
name: i18n-sync
description: Aggiunge o modifica chiavi i18n mantenendo la parità tra tutti i file locale del progetto.
model: sonnet
---

# i18n sync

Leggi `.claude/frontend-kit.json` per `i18n.dir` (cartella dei locale) e `i18n.reference` (locale di riferimento). Se `subprojects` contiene più voci, ogni sottoprogetto ha i propri locale: trattali separatamente.

## 1. Inventario

Elenca sempre i locale prima di toccare qualsiasi chiave:

```
ls <i18n.dir>
```

Non assumere quali e quanti siano. Il locale di riferimento è `i18n.reference`: è la fonte della struttura, gli altri gli si allineano.

I locale possono stare in due layout: un file per lingua (`<dir>/it-IT.json`) oppure, come in i18next, una cartella per lingua con un file per namespace (`<dir>/it/common.json`). Nel secondo caso `i18n.reference` è il nome della cartella (`it`) e la parità si verifica **per namespace**: ogni lingua deve avere lo stesso file con le stesse chiavi del riferimento. Aggiungere un namespace significa crearlo in tutte le lingue.

## 2. Aggiunta di una chiave

1. Aggiungi la chiave nel locale di riferimento, nella posizione corretta della gerarchia.
2. Replica la **stessa** chiave in **tutti** gli altri locale, con la traduzione nella loro lingua.
3. Mantieni formattazione, indentazione e ordinamento già in uso nel file: un diff rumoroso nasconde la modifica vera.

Naming: segui la convenzione già presente nel progetto (per esempio `area.componente.elemento`). Non introdurre uno schema nuovo accanto a uno esistente.

## 3. Rinomina e rimozione

Una rinomina è una rimozione più un'aggiunta: va fatta in tutti i locale nello stesso passaggio. Prima di rimuovere una chiave, verifica con grep su tutto il sorgente che non sia più usata da nessun template o componente (in React, da nessuna chiamata `t('...')` o `<Trans i18nKey="...">`) — comprese le interpolazioni costruite dinamicamente, che grep sul nome completo non intercetta.

## 4. Traduzioni

- Ortografia completa della lingua di destinazione: accenti, diacritici e caratteri speciali vanno scritti correttamente, mai sostituiti con l'equivalente ASCII.
- Non lasciare il testo della lingua di partenza nei locale tradotti, tranne per i brand e i termini invariabili.
- Se il progetto ha uno script di traduzione automatica, eseguilo e **rivedi** il risultato: le traduzioni automatiche sbagliano i termini di dominio.
- Se il progetto genera un hash o un indice dei file i18n, rigeneralo con lo script del progetto dopo la modifica.

## 5. Verifica

L'hook `post-i18n-parity` segnala automaticamente chiavi mancanti o in più rispetto al riferimento a ogni scrittura di un locale. Se segnala qualcosa, risolvilo prima di proseguire: la parità è un invariante, non un suggerimento.

Alla fine, conferma quanti locale hai aggiornato e quante chiavi hai toccato.
