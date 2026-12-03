# Mod "kit-status": stato del kit in status line e banda

Data: 2026-12-03. Stato: bozza da approvare.

## Intento

Oggi il kit comunica con testo: un riepilogo all'avvio (`session-start.js`) che sparisce subito, e promemoria (`stop-test-reminder`, `pre-commit-reminder`). Chi lavora non ha una vista persistente che risponda a due domande:

1. **Posso committare?** Branch, file modificati, ultimo esito dei test, coverage rispetto alla soglia.
2. **Il kit è sano?** Strumenti obbligatori (graphify, CLI del forge, plugin compagni) a posto o da sistemare.

Il mod le mostra nella status line e, quando c'è qualcosa da sistemare, in una banda sopra il prompt con il comando suggerito.

## Obiettivi

- Status line sempre visibile con entrambe le risposte.
- Banda sopra il prompt solo quando serve un'azione, con il comando da eseguire (mai eseguito dal mod).
- Nessun calcolo duplicato: il mod legge, non ricalcola.
- Nessuna regressione per chi non installa il mod.

## Non-obiettivi

- Nessun pannello laterale, tema, suono o slash command in questa versione.
- Il mod non lancia test, non esegue comandi di riparazione, non interroga la rete.
- Nessun supporto di superfici diverse dal terminale oltre a quanto l'API dà gratis.

## Anti-obiettivi (sarebbe un fallimento anche se funziona)

- Un ✓ sui test quando i file sono stati modificati dopo la corsa.
- Un secondo punto che calcola lo stato degli strumenti.
- Rallentare l'avvio della sessione o i hook del kit.

## Vincoli

- Il kit non ha dipendenze né package manager; i suoi script sono Node (CommonJS) con test `node:test` e coverage ≥ 95% (branches, functions, lines) su macOS/Linux. Ogni modifica al kit porta i suoi test.
- Regole di codice del progetto: graffe sempre, niente ternari, niente commenti salvo il WHY, JSDoc sui metodi nuovi o modificati, preferire strategy pattern e mapping dinamico.
- Un mod è un modulo TypeScript (`hooks/register.tsx`) senza accesso diretto a DOM o Node: legge file e lancia processi solo tramite `$.fs` e `$.process`. Si valida con `claude plugin validate` e si prova con `claude plugin test`.
- Git del progetto: branch dedicato, merge locale su develop, PR verso main; niente trailer di attribuzione AI.

## Approcci considerati

1. **Il kit scrive l'esito dei test in un file, il mod lo legge** (scelta).
2. Il mod osserva i comandi Bash e ne estrae l'esito: non vede i test lanciati fuori sessione, la coverage va estratta dal testo, duplica la logica del comando. Scartato.
3. Il mod lancia i test da sé: lento, in conflitto con la regola "mai test concorrenti". Scartato.

## Disegno

### Parti

**A. Il kit registra l'ultimo esito dei test (modifica a `frontend-kit`).**
Un hook `PostToolUse` su `Bash`, che si attiva quando il comando coincide con `config.test.command`, scrive un file JSON di stato per progetto. Contenuto minimo: `at` (inizio del comando, in ms), `passed` (booleano), `partial`, `command` e, in un repository git, `head` (commit corrente). Se l'esito riporta anche la coverage, `coverage: { lines, branches, functions }` e `threshold` (da config).
*Scelta mia:* l'esito pass/fail vale per qualsiasi runner; le percentuali di coverage si riportano solo quando il formato è affidabile. Per il runner `node` si usa il reporter `lcov` di Node scritto su file, non il parsing del testo. Gli altri runner restano senza percentuali finché non si aggiunge il loro parser; il mod in quel caso mostra solo ✓/✗.
*Scelta mia (rivista dopo il controllo del progetto):* l'hook gira dopo il comando e non può aggiungere flag. Perciò `coverage.js` aggiunge al runner un secondo reporter `lcov` su file, accanto all'output a video (`stdio: 'inherit'` resta); l'hook legge quel file se è più recente dell'inizio del comando. Per gli altri runner il file non esiste e il mod mostra solo ✓/✗.

**Riconoscere il comando.** L'hook registra solo se il comando, tolti il prefisso `rtk` e un eventuale `cd ... &&`, coincide con `config.test.command`. Con argomenti in più (per esempio `--test-name-pattern`) l'esito è registrato come `partial: true` e il mod non lo mostra mai come ✓.

**Esito di un test fallito.** Se `PostToolUse` non riceve i comandi falliti, si aggancia anche `PostToolUseFailure` con lo stesso scrittore. Questa verifica è il primo passo del piano, prima di ogni altro lavoro.

**B. Il mod `kit-status` (nuovo plugin in `plugins/kit-status/`).**
- `status line`: `branch · N modificati · test ✓/✗ cov X% (≥soglia) · kit ✓/⚠`.
- Banda sopra il prompt: compare solo se uno strumento obbligatorio è da sistemare, o se i test sono falliti o sotto soglia; mostra il comando proposto.
- Sorgenti lette, non calcolate: `~/.cache/frontend-kit/toolchain.json` (righe `level`, `what`, `detail`, `fix`) per gli strumenti; il file di stato di A per i test; `git` per branch e file modificati.
- Aggiornamento: a ogni evento rilevante (fine turno, tool call completata) rilegge i file; nessun polling.

**C. Invalidazione ("vecchio").**
L'esito è considerato vecchio se un file modificato ha data successiva a `at`. In quel caso la status line mostra `test ? (da rieseguire)` al posto di ✓/✗. Il confronto vive nel mod; il file di stato non si riscrive.
L'esito è vecchio anche se `head` registrato differisce dal commit corrente (commit, checkout, pull): dopo un commit la status line mostra `test ? (da rieseguire)` finché i test non girano di nuovo. Una corsa parziale non è mai ✓ e la sua coverage non conta per la soglia.
I file "modificati" sono quelli di `git status --porcelain` (tracciati modificati e non tracciati non ignorati). Il file di stato è ignorato da git, quindi non conta. La data si legge con `$.fs.stat` (o, se non basta, con `$.process`).

### Stati e degrado

| Situazione | Status line |
|---|---|
| Nessun file di stato (mai eseguiti test) | `test —` |
| Esito valido, passato, sopra soglia | `test ✓ cov 100% (≥95)` |
| Esito valido, runner senza coverage | `test ✓` |
| Fallito o sotto soglia | `test ✗` e banda |
| Vecchio | `test ? (da rieseguire)` |
| `toolchain.json` assente | `kit —` (nessun errore) |
| File illeggibile o JSON non valido | trattato come assente, mai un'eccezione |

Gli input letti da file sono non verificati: il mod li valida prima di usarli.

### Dove vive

- Plugin separato in `plugins/kit-status/` (manifest, hooks, types, test del mod), registrato in `marketplace.json` come secondo plugin; chi non lo installa non cambia nulla.
- La modifica A resta in `plugins/frontend-kit/scripts/` con test nella suite esistente.

## Stato degli strumenti

Le righe di `toolchain.json` hanno `level` ∈ `ok`, `missing`, `outdated`, `unknown`. Sono "obbligatori" quelli che il riepilogo di avvio già tratta così (`session-start.js`); il mod usa la stessa regola e la stessa sorgente, senza ridefinirla. `missing` e `outdated` danno ⚠ e banda; `unknown` non genera allarme. Nella banda compare il `fix` della prima riga da sistemare, con un contatore se ce ne sono altre. Le righe con `scope: 'project'` si scartano: la cache è per utente e quelle righe sono dell'ultimo progetto diagnosticato, non di quello aperto.

## Piattaforme e verifica

- v1 per macOS e Linux (percorso `~/.cache/frontend-kit/`, per utente; lo stato dei test è invece per progetto).
- Il mod si prova con `claude plugin test` e si valida con `claude plugin validate plugins/kit-status`; non rientra nella soglia di coverage di `node` del kit, che misura solo `scripts/`. La modifica A resta dentro quella soglia.

## Cosa resta al costruttore

- Verificare cosa riceve un hook `PostToolUse` su `Bash` (esito, exit code) e, se un test fallito arriva da un altro evento, agganciarsi a quello.
- Posizione esatta del file di stato nel progetto e relativa riga in `.gitignore` (proposta mia: sotto `.claude/`, ignorato da git).
- Se `$.fs` raggiunge `~/.cache` e il progetto; se no, esporre lo stato in un modo che il mod possa leggere.
- Aspetto preciso e abbreviazioni della status line per larghezze strette.
- Soglia di larghezza sotto cui la banda si comprime.

## Calls mie da controllare

1. Estensione a qualsiasi runner con solo pass/fail, coverage solo dove affidabile (v1: runner `node`).
2. Il file di stato è per progetto, non per utente.
3. Il mod è un plugin separato, non una cartella dentro `frontend-kit`.

## Esiti dello spike (2026-12-03)

- Un comando Bash riuscito arriva a `PostToolUse` (`tool_response`: stdout, stderr, interrupted); uno fallito arriva solo a `PostToolUseFailure` con `error: "Exit code N"` e `is_interrupt`. L'hook di registrazione si collega a entrambi e distingue con `hook_event_name`.
- `$.fs.stat` restituisce `mtimeMs`; un file fratello (`./model`) si può importare da `register.tsx` (come `look.ts` con `make-colors`).

## Limiti noti della v1

- `toolchain.json` è per utente: il mod scarta le righe `scope: project` ma, a differenza di `session-start.js`, non scarta la cache quando `versions` non corrisponde alla macchina (servirebbe rifare in questo mod il calcolo delle versioni locali, che vive in `toolchain.js`).
- Se `printenv HOME` fallisce, la cartella home resta vuota per la sessione e gli strumenti mostrano `kit —`.
- Un rename è riconosciuto solo se segnalato nella colonna dell'index di `git status`.
- `parseLcov` non controlla che gli elementi coperti siano al più quelli trovati.
- Senza la riga in `.gitignore` il file di stato compare in `git status` e rende l'esito sempre "vecchio".
- Un comando preceduto da `cd altrove &&` vale come corsa di questo progetto.
- Il refresh parte dopo ogni tool call, senza farla attendere; su repository molto grandi `git status` può costare.
