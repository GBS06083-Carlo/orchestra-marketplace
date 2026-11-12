# Informativa sulla privacy — frontend-kit

Questa informativa descrive quali dati tratta il plugin `frontend-kit`.

## Dati dell'utente

Il plugin non raccoglie, non memorizza e non trasmette dati personali o dati d'uso. Non include telemetria, analytics né sistemi di tracciamento.

## Richieste di rete

Il plugin non invia dati dell'utente a server del titolare. L'unica richiesta di rete che il kit esegue da sé è una lettura pubblica dei metadati del pacchetto graphify (versione più recente) sul registry pubblico PyPI. La richiesta non contiene dati dell'utente.

Le altre richieste di rete sono eseguite dalle CLI che il plugin invoca (per esempio `gh`, `glab`, `graphify`, `rtk`, `caveman`): usano gli account e le configurazioni dell'utente, secondo le rispettive informative.

## Autenticazione e segreti

Il plugin non gestisce credenziali, token o segreti. I login ai servizi (Figma, Atlassian tramite OAuth, GitHub o GitLab tramite le loro CLI) avvengono fuori dal plugin, con gli strumenti e gli account dell'utente. Il kit non legge né conserva questi valori.

I server MCP Figma e Atlassian sono forniti dal plugin tramite `.mcp.json`: i dati che scambiano con quei servizi sono regolati dalle loro condizioni e informative.

## File locali

Il plugin legge e scrive file nel repository in cui è usato (configurazione `.claude/frontend-kit.json`, `CLAUDE.md`, script, hook del grafo). Non invia questi file a terzi.

## Contatti

Per domande su questa informativa, contatta il titolare del plugin, Carlo Conflitti.
