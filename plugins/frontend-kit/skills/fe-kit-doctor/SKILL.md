---
name: fe-kit-doctor
description: Controlla e ripara il kit stesso e gli strumenti su cui si appoggia - versione del plugin installato, la CLI del forge (gh o glab), graphify (CLI, skill e git hook), i plugin compagni superpowers, claude-code-setup e playwright, i server MCP Figma e Jira, e gli strumenti personali dell'utente rtk e caveman. Da usare quando l'avvio di sessione segnala qualcosa da sistemare, o periodicamente per aggiornare.
---

# fe-kit-doctor

Porta la toolchain del kit allo stato corretto. Rispondi in italiano.

Il principio: **niente si installa o si aggiorna senza che l'utente lo abbia approvato in questa conversazione.** L'hook di avvio si limita a segnalare; questa skill esegue, ma solo dopo aver mostrato cosa farà. Installare software sulla macchina di qualcuno è un'azione che va chiesta ogni volta, anche quando l'ha già approvata ieri.

## 1. Diagnosi

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.js"
```

Stampa lo stato di ogni strumento e, per quelli da sistemare, il comando esatto. Riporta l'output reale: non riassumerlo in «tutto a posto» se qualcosa non lo è.

Cosa controlla:

| Strumento | Perché serve al kit |
|---|---|
| `frontend-kit` stesso | la copia installata in `~/.claude/plugins/cache` e il sorgente del marketplace si disallineano in modo indipendente: un `git pull` senza `claude plugin update` lascia attiva la versione vecchia, e il kit si comporta diversamente da come è documentato |
| `graphify` CLI (pacchetto pipx `graphifyy`) | costruisce il grafo di conoscenza del progetto, da cui partono le analisi di architettura |
| skill `graphify` in `~/.claude/skills/` | è la copia versionata dei comandi: se resta indietro rispetto alla CLI descrive comandi che non esistono più |
| git hook di graphify nel repository | ricostruiscono il grafo dopo commit, cambio di branch, merge e rebase. Compaiono **solo dove `graphify-out/` esiste già**: a chi non usa graphify non si propone nulla |
| `gh` **o** `glab` | la CLI del forge di **questo** progetto, ricavata dal remoto o da `git.forge`: `/pre-pr` la usa per aprire la richiesta di merge e per leggere i branch protetti. Si verifica solo quella pertinente; installata e autenticata restano due stati distinti, e l'autenticazione si controlla sull'host del remoto, non in generale |
| `superpowers` | brainstorming, sviluppo guidato da subagent, debug sistematico, TDD rosso/verde |
| `claude-code-setup` | analizza un progetto e suggerisce hook, skill, agenti e MCP su misura |
| `playwright` | pilota un browser reale per verificare in pagina le modifiche UI |
| MCP `figma`, `atlassian` | forniti dal plugin stesso (`.mcp.json`): qui si verifica solo che siano stati caricati e autenticati |
| `rtk` (CLI + hook) | strumento personale dell'utente, non del kit: riscrive i comandi di shell in una forma più compatta prima che il modello li legga. Si verifica perché cablato in `~/.claude/settings.json`, non in un progetto |
| `caveman` (CLI, binari locali, hook, MCP) | altro strumento personale: comprime output e memoria e li rende recuperabili. Quattro stati distinti perché si disallineano in modo indipendente — la CLI da npm, i binari compagni scaricati a parte, gli hook in `~/.claude/settings.json`, il server MCP |

## 2. Proposta

Mostra l'elenco di ciò che manca o è disallineato, con il comando corrispondente, e chiedi **una sola volta** cosa applicare: tutto, una parte, niente. Se non c'è nulla da fare, dillo e fermati: non proporre aggiornamenti inventati.

Distingui sempre due categorie, perché hanno conseguenze diverse:

- **installazioni e aggiornamenti** (`pipx`, `claude plugin install`) — modificano la macchina, valgono per ogni progetto;
- **autenticazioni MCP** — aprono il browser e legano il tuo account a un server esterno.

## 3. Esecuzione

Un comando alla volta, in foreground, riportando l'esito reale di ciascuno. Se uno fallisce, fermati e spiega: non proseguire con i successivi dando per scontato che il primo sia andato a buon fine.

Dopo un `pipx upgrade graphifyy`, riallinea sempre la skill:

```
graphify install --platform claude
```

La CLI aggiornata e la skill vecchia sono una combinazione che produce errori silenziosi — comandi documentati che non esistono più.

`graphify hook install` va eseguito **dentro il repository**, non dalla radice di un workspace multi-repo: installa hook in `.git/hooks`, e ogni sottoprogetto ha il proprio. La diagnosi lo propone già nella forma giusta. Il comando è idempotento: rilanciarlo su un repository che li ha già li riscrive aggiornati.

Per il kit stesso vale la stessa logica in due passi: `git -C <sorgente> pull` scarica la versione nuova, `claude plugin update frontend-kit@<marketplace>` la installa. Se la diagnosi mostra entrambe le righe, esegui prima il pull: l'update da solo reinstallerebbe la versione che c'è già. Il kit aggiornato entra in vigore **alla sessione successiva**, quindi non dare per scontato che una correzione appena installata sia già attiva in questa.

Il primo `claude plugin install` di una sessione può richiedere di registrare prima il marketplace (`claude plugin marketplace add claude-plugins-official`). I plugin appena installati si caricano **alla sessione successiva**: dillo invece di lasciare credere che siano già attivi.

La riga `rtk (hook Claude Code)` non ha un comando CLI dedicato: la correzione è un'aggiunta JSON a `~/.claude/settings.json` (un hook `PreToolUse` con matcher `"Bash"` e comando `rtk hook claude`). Mostra all'utente la voce esatta che stai per scrivere e usa `Edit`, non un comando di shell. Le righe `caveman` hanno invece comandi dedicati (`caveman setup --install`, `caveman hooks install claude`, `caveman mcp install claude --server caveman`): eseguili come gli altri, uno alla volta.

## 4. MCP

`figma` e `atlassian` arrivano dal plugin, quindi non vanno installati. Possono però non essere autenticati: entrambi usano OAuth e aprono il browser.

- Figma: serve l'app desktop aperta sul file, o un link al file.
- Jira/Confluence (`atlassian`): l'autenticazione è legata al sito Atlassian dell'organizzazione.

Non avviare un'autenticazione di tua iniziativa: proponila e lascia che sia l'utente a chiederla. Se un tool MCP fallisce per mancanza di autorizzazione, dillo e indica lo strumento di autenticazione, senza tentare aggiramenti.

## 5. Riepilogo

Chiudi con: cosa hai eseguito e con quale esito, cosa hai lasciato stare perché l'utente non l'ha approvato, e se serve riavviare la sessione.
