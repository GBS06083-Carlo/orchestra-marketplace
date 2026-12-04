---
name: completion-gate
description: Verifica i criteri di completamento prima di dichiarare finito un task. Da eseguire alla fine di ogni task di sviluppo.
model: sonnet
---

# Completion gate

Leggi `.claude/frontend-kit.json` per i comandi (`test.command`, `test.threshold`, `lint`, `build`, `docs.generate`) e il `CLAUDE.md` del progetto per le regole. Se `subprojects` contiene più voci, applica la gate separatamente a ogni sottoprogetto toccato.

Non dichiarare un task finito finché tutti e cinque i punti non sono soddisfatti. Un punto non applicabile va dichiarato tale con il motivo, non saltato in silenzio.

## 1. Perimetro

- [ ] Tutto ciò che è stato richiesto è implementato.
- [ ] **Solo** ciò che è stato richiesto: nessuna funzionalità, refactor o astrazione non chiesta. Un bug estraneo trovato strada facendo si corregge solo se banale e a basso rischio, dichiarandolo e tenendolo separato dal resto; se è più grosso si segnala, non si corregge d'impulso.
- [ ] I casi limite pertinenti alla richiesta sono gestiti.
- [ ] Nessuna implementazione a metà.

## 2. Test e coverage

- [ ] Ogni logica nuova o modificata ha copertura di test.
- [ ] `<test.command>` passa, con l'output reale verificato.
- [ ] Le soglie di coverage sono rispettate su tutte le metriche.
- [ ] I test usano le API del runner configurato, senza mescolarne due.

## 3. Build e tipi

- [ ] Nessun errore di compilazione: `<build>` (e, se il progetto usa TypeScript, nessun errore di tipo).
- [ ] Nessuna regressione di lint: `<lint>`.
- [ ] Nessun nuovo warning o errore in console.

## 4. Accessibilità e i18n

Applicabile solo se il task ha toccato la UI.

- [ ] WCAG 2.2 AA verificato sui componenti modificati.
- [ ] Ogni attributo di accessibilità usa una chiave di traduzione, non testo letterale.
- [ ] Ogni chiave nuova è presente in **tutti** i file locale.
- [ ] Nessun testo visibile all'utente scritto direttamente nel template (in React, nel JSX).

## 5. Documentazione

- [ ] JSDoc aggiornato sui metodi nuovi o modificati.
- [ ] Specifica API allineata, se i contratti sono cambiati.
- [ ] Documentazione di architettura aggiornata, se la struttura è cambiata.
- [ ] `<docs.generate>` eseguito, se configurato.

## Dichiarazione

Usa questa frase **solo** quando tutti e cinque i punti sono soddisfatti e verificati con comandi reali:

```
COMPLETION GATE SUPERATA: requisiti implementati e verificati secondo gli standard del progetto.
```

Se un punto non è superato, dillo esplicitamente indicando quale e perché, invece di dichiarare il task finito.
