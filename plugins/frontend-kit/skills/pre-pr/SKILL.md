---
name: pre-pr
description: Pipeline di controllo prima di un commit o di una PR - convenzioni di codice, completion gate, accessibilità e preparazione del commit.
---

# Pre-PR

Pipeline da eseguire prima di committare o aprire una PR. Non committa e non pusha: l'ultimo passo prepara soltanto il messaggio.

Leggi `.claude/frontend-kit.json` per `subprojects` e i comandi.

## 1. Perimetro

Se `subprojects` contiene più voci, la radice potrebbe non essere un repository: esegui `git -C <sottoprogetto> status --short` per ciascuno e considera solo quelli con modifiche, trattandoli separatamente. Altrimenti `git status --short` sul progetto.

Ispeziona il diff di ogni file: non dare per scontato che tutto ciò che è modificato appartenga al task.

## 2. Revisione delle convenzioni

Lancia l'agente `code-rules-reviewer` sul diff. Correggi le violazioni **obbligatorie**; valuta le preferenze caso per caso senza trasformarle in un refactor non richiesto.

## 3. Accessibilità e i18n

Se il diff contiene template o fogli di stile, lancia l'agente `a11y-i18n-auditor`. Se contiene solo logica, saltalo dichiarandolo.

## 4. Completion gate

Esegui la skill `completion-gate` per ogni sottoprogetto toccato: perimetro, test e coverage, build e lint, accessibilità e i18n, documentazione. Se un punto non passa, risolvilo prima di proseguire: non si prepara un commit sopra una gate rossa.

## 5. Preparazione del commit

Lancia l'agente `commit-preparer`: separa i file del task da quelli estranei, propone i comandi `git add` con i percorsi precisi e il messaggio nello stile della cronologia del repo.

## Output

Per ogni sottoprogetto: violazioni trovate e risolte, esito della completion gate, file da includere e da escludere con il motivo, messaggio di commit proposto. Dichiara esplicitamente i passi saltati e il perché.
