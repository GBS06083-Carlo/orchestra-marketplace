---
name: pre-pr
description: Pipeline di controllo prima di un commit, di una pull request o di una merge request - convenzioni di codice, completion gate, accessibilità e preparazione del commit.
model: sonnet
---

# Pre-PR

Pipeline da eseguire prima di committare o di aprire la richiesta di merge. Non committa, non pusha e non apre nulla: prepara il messaggio e, in chiusura, il comando pronto da eseguire.

Leggi `.claude/frontend-kit.json` per `subprojects` e i comandi.

## 0. Di che forge si tratta

Il nome della cosa che stai preparando dipende da dove vive il repository, e sbagliarlo confonde: su GitLab non esistono le pull request, su GitHub non esistono le merge request. Determinalo una volta, all'inizio: se `.claude/frontend-kit.json` dichiara `git.forge`, vale quello — è lì proprio per i casi che l'URL non rivela, come un GitLab self-hosted su un dominio aziendale. Altrimenti ricavalo da `git remote get-url origin`:

| Host | Si chiama | Comando per aprirla |
|---|---|---|
| GitHub | pull request (PR) | `gh pr create --base <target> --title … --body …` |
| GitLab, anche self-hosted | merge request (MR) | `glab mr create --target-branch <target> --title … --description …` |
| Altro (Bitbucket, Gerrit, un remoto che non è un forge) | usa il termine del forge, o «richiesta di merge» se non lo conosci | nessuno: lo apre l'utente dall'interfaccia web |

Da lì in avanti usa **quel** termine in tutto l'output, incluso il riepilogo finale. Il nome della skill resta `/pre-pr` per entrambi: è il comando con cui la si invoca, non un'affermazione su quale forge si stia usando.

Se `origin` non esiste, se il remoto non è riconoscibile o se la CLI del forge non è installata o non è autenticata, non è un problema da risolvere: prepara comunque tutto il resto e dillo. Non installare CLI e non autenticare nulla di tua iniziativa.

## 1. Perimetro

Se `subprojects` contiene più voci, la radice potrebbe non essere un repository: esegui `git -C <sottoprogetto> status --short` per ciascuno e considera solo quelli con modifiche, trattandoli separatamente. Altrimenti `git status --short` sul progetto.

Ispeziona il diff di ogni file: non dare per scontato che tutto ciò che è modificato appartenga al task.

## 2. Revisione delle convenzioni

Lancia l'agente `code-rules-reviewer` sul diff. Correggi le violazioni **obbligatorie**; valuta le preferenze caso per caso senza trasformarle in un refactor non richiesto.

## 3. Accessibilità e i18n

Se il diff contiene template, fogli di stile o componenti JSX (`.tsx`/`.jsx`), lancia l'agente `a11y-i18n-auditor`. Se contiene solo logica, saltalo dichiarandolo.

## 4. Completion gate

Esegui la skill `completion-gate` per ogni sottoprogetto toccato: perimetro, test e coverage, build e lint, accessibilità e i18n, documentazione. Se un punto non passa, risolvilo prima di proseguire: non si prepara un commit sopra una gate rossa.

## 5. Preparazione del commit

Lancia l'agente `commit-preparer`: separa i file del task da quelli estranei, propone i comandi `git add` con i percorsi precisi e il messaggio nello stile della cronologia del repo.

## 6. Comando per aprire la richiesta

Preparalo, non eseguirlo: aprire una PR o una MR è un gesto pubblico, visibile al team, e va autorizzato esplicitamente come il commit.

Il branch di destinazione non è sempre quello di default: in un flusso con `develop`, una feature va lì, non su `main`. Ricavalo da come lavora il repository (`git log --oneline --graph -15` mostra dove confluiscono i branch) e, nel dubbio, chiedilo invece di assumere `main`.

Il branch di lavoro deve già esistere sul remoto: `gh pr create` propone di pusharlo, `glab mr create` lo fa solo con `--push` o `--fill`. Il push resta un comando a parte, da autorizzare a parte — e se la destinazione è protetta, l'hook `pre-commit-reminder` lo blocca comunque, com'è giusto.

Titolo e descrizione vengono dal messaggio di commit già preparato, non riscritti da zero. Se `git.noAiAttribution` è attivo nella config, la descrizione non porta firme né footer di attribuzione AI: vale per la richiesta di merge esattamente come per il commit.

## Output

Per ogni sottoprogetto: violazioni trovate e risolte, esito della completion gate, file da includere e da escludere con il motivo, messaggio di commit proposto e comando per aprire la richiesta di merge, chiamata col nome che usa quel forge. Dichiara esplicitamente i passi saltati e il perché.
