---
name: accessibility-check
description: Verifica la conformità WCAG 2.2 AA e che gli attributi di accessibilità siano tradotti. Da usare dopo ogni modifica alla UI.
model: sonnet
---

# Accessibility check

Leggi `.claude/frontend-kit.json` per `i18n.dir` e `i18n.reference`. Per un audit completo con correzioni delega all'agente `a11y-i18n-auditor`; questa skill è la checklist da applicare durante la modifica.

## 1. Perimetro

Individua i file UI toccati con `git diff --name-only`: template, fogli di stile, componenti (in React i file `.tsx`/`.jsx`, dove le stesse regole valgono sul JSX). Se il diff è vuoto, chiedi cosa controllare invece di controllare tutto.

## 2. Semantica

- HTML semantico prima di ARIA: `<button>` per le azioni, `<a>` per la navigazione, `<nav>`, `<main>`, `<header>`, `<footer>` per i landmark.
- Nessun ruolo ARIA ridondante: `role="button"` su un `<button>` e `role="navigation"` su un `<nav>` sono errori, non ridondanze innocue.
- Un solo `<main>` per pagina; `role="region"` con etichetta per le sezioni al suo interno.
- Gerarchia dei heading senza salti. Cambiare la semantica di un elemento per l'accessibilità non deve cambiarne l'aspetto: applica la classe tipografica che preserva il rendering originale, e non aggiungere classi a elementi la cui semantica non è cambiata.
- `fieldset` con `legend` per i gruppi di controlli correlati.

## 3. Tastiera e focus

- Ogni elemento interattivo è raggiungibile con Tab e azionabile con Invio o Spazio.
- Focus visibile sempre: non rimuovere l'outline senza sostituirlo con un indicatore equivalente.
- Focus gestito per i contenuti dinamici: all'apertura di una modale il focus entra, alla chiusura torna all'elemento che l'ha aperta.
- Nessuna trappola di focus.
- I pattern ARIA complessi vanno implementati per intero (un `radiogroup` richiede roving tabindex e navigazione con le frecce) oppure sostituiti con l'equivalente nativo.

## 4. Testo e contrasto

- Contrasto 4.5:1 per il testo normale, 3:1 per il testo grande e i componenti UI.
- Zoom fino al 200% senza perdita di contenuto o funzionalità.
- Errori di form accessibili e associati al campo, non solo colorati di rosso.
- Label in Name: il nome accessibile deve contenere il testo visibile dell'elemento. Se il testo visibile basta già, non aggiungere un'etichetta accessibile che lo contraddica.

## JSX (React)

- Nomi degli attributi JSX: `htmlFor`, `className`, `tabIndex`. Ogni controllo ha un'etichetta associata; per gli `id` univoci usa `useId` (React 18 o superiore).
- `role` e attributi di accessibilità sull'elemento condizionale stesso, non su un wrapper sempre presente.
- Contenuti dinamici: il focus si sposta con un `ref` e torna all'elemento che li ha aperti; gli aggiornamenti senza focus usano `aria-live`.
- `<button>` per le azioni: un `<div onClick>` senza ruolo, `tabIndex` e tastiera non è accettabile.

## 5. i18n degli attributi

- Ogni `alt`, `aria-label`, `aria-describedby`, `title` usa una chiave di traduzione.
- Elenca i locale con `ls <i18n.dir>` prima di aggiungere chiavi: non assumere quali siano.
- Ogni chiave nuova va aggiunta in **tutti** i locale, con le traduzioni corrette e i caratteri accentati al posto giusto.

## Limiti

Contrasto e comportamento allo zoom non sono verificabili leggendo il codice: dichiaralo invece di darli per buoni. Per le modifiche sostanziali raccomanda la verifica manuale con un'estensione di audit e con uno screen reader (NVDA, JAWS, VoiceOver).
