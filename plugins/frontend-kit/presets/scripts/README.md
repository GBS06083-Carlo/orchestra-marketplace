# presets/scripts

Script che le skill del kit **copiano** nel progetto, invece di descriverli e lasciare che vengano riscritti ogni volta.

Il resto di `presets/` è materiale per il modello — `CLAUDE.md.template`, `angular/rules.md`. Questa cartella no: è codice che finisce nel repository dell'utente e che lì continua a vivere. Si legge e si modifica con lo stesso metro del resto del kit.

Quando copi uno di questi file in un progetto:

- **non sovrascrivere** un file o uno script npm che esiste già. Un progetto avviato ha le sue ragioni, e `frontend-kit:init` non tocca il codice applicativo;
- riporta all'utente cosa hai copiato e quali voci di `package.json` hai aggiunto;
- i frammenti `*-fragment.json` vanno **fusi** nel `package.json`, non copiati come file.

## ssl/

`generate-ssl-cert.js` e `check-ssl-cert.js`: certificato HTTPS locale con `mkcert`, per lo script `start:https`. Script Node (non bash), scritti per girare su macOS, Linux e Windows senza bash (la portabilità su Windows non è stata verificata su macchina reale), e `check-ssl-cert.js` legge il certificato con `crypto.X509Certificate` invece di invocare `openssl` — nessun binario esterno da avere installato per la sola verifica.

Vanno copiati solo se l'utente ha chiesto HTTPS locale. Si configurano dall'ambiente (`SSL_DIR`, `SSL_NAME`, `SSL_HOSTS`, `SSL_PORT`), con default che funzionano su `localhost:4200` senza toccare nulla.

Due avvertenze da ripetere all'utente, non da dare per scontate:

- `mkcert -install` modifica il trust store di sistema. Gli script **non** lo eseguono mai: se manca, lo dicono e si fermano;
- la cartella del certificato contiene una chiave privata. Va in `.gitignore`.

Esempio di script npm che li usa:

```json
"start:https": "node ./scripts/check-ssl-cert.js && ng serve --ssl --ssl-cert ./ssl/localhost.crt --ssl-key ./ssl/localhost.key"
```

`check-ssl-cert.js` sta davanti all'avvio perché un certificato scaduto, senza di lui, si presenta come un errore oscuro del dev server invece che come «il certificato è scaduto».

## changelog/

`changelog-template.hbs` più `package-json-fragment.json`, per `auto-changelog` (`^2.6.0`).

Il template raggruppa i commit per prefisso convenzionale — feat, fix, break, chore, build, ci, docs, perf, test, refactor, style, sonar — e `replaceText` toglie il prefisso dal testo mostrato, perché lo dice già il titolo della sezione.

Da adattare al progetto prima di scrivere il frammento:

- `ORGANIZZAZIONE.atlassian.net` nella prima voce di `replaceText`: trasforma `[ABC-123]` in un link al ticket. Se il progetto non usa Jira, **togli quella voce** invece di lasciare un link che non porta da nessuna parte;
- `npm run changelog` nello script `version`: sostituisci `npm` con il package manager del progetto (`pnpm run changelog`, ...);
- lo script `version` è un hook di `npm version`, quindi il changelog si rigenera al bump. Se il progetto non versiona così, copia solo `changelog`.

`CHANGELOG.md` è fra i file che il kit considera generati (`pre-file-guard.js`): va rigenerato con questo comando, non modificato a mano.

## npm-lock/

`sync-npm-lock.js`, per i progetti che si sviluppano con `pnpm`, `yarn` o `bun` ma le cui pipeline di rilascio restano su npm. Script Node, non bash: gira identico su macOS, Linux e Windows.

Va copiato solo quando il package manager di sviluppo non è npm. Rigenera `package-lock.json` con `npm install --package-lock-only --ignore-scripts --prefer-online --loglevel=error`, così la pipeline trova sempre un lockfile allineato al `package.json` corrente senza che nessuno lo tocchi a mano — anche lui è fra i file generati di `pre-file-guard.js`.

Va agganciato allo script `version`, non a `postinstall`: `version` gira solo al rilascio, dopo il bump e prima del commit di versione, quindi il lockfile finisce nel commit del rilascio. Un `postinstall` lo rigenererebbe a ogni install, con una risoluzione npm completa che può essere lenta e bloccare lo sviluppo. Non serve un git hook: il kit non installa git hook nativi di propria iniziativa (vedi la nota su `graphify hook install` in `frontend-kit:init`).

```json
"version": "... && node ./scripts/sync-npm-lock.js && git add package-lock.json"
```

Lo script fallisce con exit code 1 se `npm` manca o la rigenerazione fallisce: un rilascio con `package-lock.json` non aggiornato verrebbe pubblicato in silenzio. `package-lock.json` resta tracciato nel repository, non va in `.gitignore`: è la pipeline di rilascio a leggerlo.
