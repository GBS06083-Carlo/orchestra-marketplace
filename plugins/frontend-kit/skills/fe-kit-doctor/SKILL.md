---
name: fe-kit-doctor
description: Controlla e ripara il kit stesso e gli strumenti su cui si appoggia - versione del plugin installato, la CLI del forge (gh o glab), graphify (CLI, skill e git hook), i plugin compagni superpowers, claude-code-setup e playwright, i server MCP Figma e Jira, e gli strumenti personali dell'utente rtk e caveman. Da usare quando l'avvio di sessione segnala qualcosa da sistemare, o periodicamente per aggiornare.
---

# fe-kit-doctor

Porta la toolchain del kit allo stato corretto. Rispondi in italiano.

Il principio: **i tool obbligatori del kit si installano con l'autorizzazione dell'utente, data quando chiama questa skill o l'init; le autenticazioni MCP no.** Il kit non funziona senza i suoi tool obbligatori, quindi questa skill deve lasciare la macchina in stato corretto, non limitarsi a un elenco di suggerimenti. L'hook di avvio si limita a segnalare. Prima di eseguire, mostra l'elenco di ciò che installerai; non serve una seconda conferma per i tool obbligatori.

## 1. Diagnosi

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.js"
```

Stampa lo stato di ogni strumento e, per quelli da sistemare, il comando esatto. Riporta l'output reale: non riassumerlo in «tutto a posto» se qualcosa non lo è.

Cosa controlla:

| Strumento | Perché serve al kit |
|---|---|
| `frontend-kit` stesso | la copia installata in `~/.claude/plugins/cache` e il sorgente del marketplace si disallineano in modo indipendente: un aggiornamento del sorgente senza `claude plugin update` lascia attiva la versione vecchia, e il kit si comporta diversamente da come è documentato |
| `graphify` CLI (pacchetto pipx `graphifyy`) | costruisce il grafo di conoscenza del progetto, da cui partono le analisi di architettura |
| skill `graphify` in `.claude/skills/graphify` di ogni sottoprogetto | è la copia versionata dei comandi, installata nel repository con `--project`: se resta indietro rispetto alla CLI descrive comandi che non esistono più |
| grafo e git hook di graphify nel repository | il grafo (`graphify update .`, solo codice) e gli hook che lo ricostruiscono dopo commit, cambio di branch, merge e rebase. Sono obbligatori in ogni sottoprogetto configurato: se manca il grafo o un hook, la riga è `missing` con il comando esatto |
| `gh` **o** `glab` | la CLI del forge di **questo** progetto, ricavata dal remoto o da `git.forge`: `/pre-pr` la usa per aprire la richiesta di merge e per leggere i branch protetti. Si verifica solo quella pertinente; installata e autenticata restano due stati distinti, e l'autenticazione si controlla sull'host del remoto, non in generale |
| `superpowers` | brainstorming, sviluppo guidato da subagent, debug sistematico, TDD rosso/verde |
| `claude-code-setup` | analizza un progetto e suggerisce hook, skill, agenti e MCP su misura |
| `playwright` | pilota un browser reale per verificare in pagina le modifiche UI |
| MCP `figma`, `atlassian` | forniti dal plugin stesso (`.mcp.json`): qui si verifica solo che siano stati caricati e autenticati |
| `rtk` (CLI + hook) | obbligatorio per il kit: riscrive i comandi di shell in una forma più compatta prima che il modello li legga. Si verifica perché cablato in `~/.claude/settings.json`, non in un progetto |
| `caveman` (CLI, binari locali, hook, MCP) | obbligatorio per il kit: comprime output e memoria e li rende recuperabili. Quattro stati distinti perché si disallineano in modo indipendente — la CLI da npm, i binari compagni scaricati a parte, gli hook in `~/.claude/settings.json`, il server MCP |

## 2. Proposta

Mostra l'elenco di ciò che manca o è disallineato, con il comando corrispondente. Se non c'è nulla da fare, dillo e fermati: non proporre aggiornamenti inventati.

Distingui tre categorie, perché hanno regole diverse:

- **tool obbligatori del kit** — `graphify` (CLI, skill, hook e grafo), `gh` o `glab` secondo `git.forge`, `superpowers`, `claude-code-setup`, `playwright`, `rtk` e `caveman` (CLI, hook e MCP), la versione del plugin. Si installano e si aggiornano senza chiedere una seconda volta: l'autorizzazione è già data quando l'utente avvia l'init o questa skill.
- **autenticazioni** — il login MCP (`figma`, `atlassian`) e il login della CLI del forge (`gh auth login`, `glab auth login --hostname <host>`) aprono il browser e legano il tuo account a un servizio. Non le esegue mai la skill: doctor mostra il comando esatto e l'utente lo lancia con `!`. Vale anche per un GitLab aziendale.

Se un comando obbligatorio non può girare da qui (richiede interazione, privilegi di amministratore, o un'autenticazione), **non fermarti in silenzio**: scrivi all'utente il comando esatto da lanciare, con il prefisso `!` perché l'output finisca nella sessione.

## 3. Esecuzione

Un comando alla volta, in foreground, riportando l'esito reale di ciascuno. Se uno fallisce, fermati e spiega: non proseguire con i successivi dando per scontato che il primo sia andato a buon fine.

Dopo un `pipx upgrade graphifyy`, riallinea sempre la skill:

```
graphify install --project --platform claude
```

Va eseguito dentro ogni repository configurato (o con `(cd <sottoprogetto> && …)` nei workspace multi-repo): scrive la skill, la sezione in `CLAUDE.md` e l'hook in `.claude/settings.json` del repository, non a livello utente. Sono file versionati: mostrane il diff all'utente prima che li committi.

La CLI aggiornata e la skill vecchia sono una combinazione che produce errori silenziosi — comandi documentati che non esistono più.

`graphify hook install` va eseguito **dentro il repository**, non dalla radice di un workspace multi-repo: installa hook in `.git/hooks`, e ogni sottoprogetto ha il proprio. La diagnosi lo propone già nella forma giusta. Il comando è idempotento: rilanciarlo su un repository che li ha già li riscrive aggiornati.

Per il kit stesso vale la stessa logica in due passi. Il primo, `claude plugin marketplace update <marketplace>`, scarica la versione nuova dal marketplace remoto. Il secondo, `claude plugin update frontend-kit@<marketplace>`, la installa. Se la diagnosi mostra entrambe le righe, esegui prima il primo: l'update da solo reinstallerebbe la versione che c'è già. Il kit aggiornato entra in vigore **alla sessione successiva**, quindi non dare per scontato che una correzione appena installata sia già attiva in questa.

Il primo `claude plugin install` di una sessione può richiedere di registrare prima il marketplace (`claude plugin marketplace add claude-plugins-official`). I plugin appena installati si caricano **alla sessione successiva**: dillo invece di lasciare credere che siano già attivi.

La riga `rtk (hook Claude Code)` non ha un comando CLI dedicato: la correzione è un'aggiunta JSON a `~/.claude/settings.json` (un hook `PreToolUse` con matcher `"Bash"` e comando `rtk hook claude`). Mostra all'utente la voce esatta che stai per scrivere e usa `Edit`, non un comando di shell. Le righe `caveman` hanno invece comandi dedicati (`caveman setup --install`, `caveman hooks install claude`, `caveman mcp install claude --server caveman`): eseguili come gli altri, uno alla volta.

## 4. MCP

`figma` e `atlassian` arrivano dal plugin, quindi non vanno installati. Possono però non essere autenticati: entrambi usano OAuth e aprono il browser.

- Figma: serve l'app desktop aperta sul file, o un link al file.
- Jira/Confluence (`atlassian`): l'autenticazione è legata al sito Atlassian dell'organizzazione.

Non avviare un'autenticazione di tua iniziativa: proponila e lascia che sia l'utente a chiederla. Se un tool MCP fallisce per mancanza di autorizzazione, dillo e indica lo strumento di autenticazione, senza tentare aggiramenti.

## 5. Riepilogo

Chiudi con: cosa hai eseguito e con quale esito, cosa hai lasciato stare perché l'utente non l'ha approvato, e se serve riavviare la sessione. Dichiara esplicitamente se i tool obbligatori sono tutti a posto: il kit non è pronto finché ne manca uno.
