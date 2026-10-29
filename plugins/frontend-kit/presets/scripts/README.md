# presets/scripts

Script che le skill del kit **copiano** nel progetto, invece di descriverli e lasciare che vengano riscritti ogni volta.

Il resto di `presets/` è materiale per il modello — `CLAUDE.md.template`, `angular/rules.md`. Questa cartella no: è codice che finisce nel repository dell'utente e che lì continua a vivere. Si legge e si modifica con lo stesso metro del resto del kit.

Quando copi uno di questi file in un progetto:

- **non sovrascrivere** un file o uno script npm che esiste già. Un progetto avviato ha le sue ragioni, e `fe-kit-init` non tocca il codice applicativo;
- riporta all'utente cosa hai copiato e quali voci di `package.json` hai aggiunto;
- i frammenti `*-fragment.json` vanno **fusi** nel `package.json`, non copiati come file.

## ssl/

`generate-ssl-cert.sh` e `check-ssl-cert.sh`: certificato HTTPS locale con `mkcert`, per lo script `start:https`.

Vanno copiati solo se l'utente ha chiesto HTTPS locale. Si configurano dall'ambiente (`SSL_DIR`, `SSL_NAME`, `SSL_HOSTS`, `SSL_PORT`), con default che funzionano su `localhost:4200` senza toccare nulla.

Due avvertenze da ripetere all'utente, non da dare per scontate:

- `mkcert -install` modifica il trust store di sistema. Gli script **non** lo eseguono mai: se manca, lo dicono e si fermano;
- la cartella del certificato contiene una chiave privata. Va in `.gitignore`.

Esempio di script npm che li usa:

```json
"start:https": "bash ./scripts/check-ssl-cert.sh && ng serve --ssl --ssl-cert ./ssl/localhost.crt --ssl-key ./ssl/localhost.key"
```

`check-ssl-cert.sh` sta davanti all'avvio perché un certificato scaduto, senza di lui, si presenta come un errore oscuro del dev server invece che come «il certificato è scaduto».

## changelog/

`changelog-template.hbs` più `package-json-fragment.json`, per `auto-changelog` (`^2.6.0`).

Il template raggruppa i commit per prefisso convenzionale — feat, fix, break, chore, build, ci, docs, perf, test, refactor, style, sonar — e `replaceText` toglie il prefisso dal testo mostrato, perché lo dice già il titolo della sezione.

Da adattare al progetto prima di scrivere il frammento:

- `ORGANIZZAZIONE.atlassian.net` nella prima voce di `replaceText`: trasforma `[ABC-123]` in un link al ticket. Se il progetto non usa Jira, **togli quella voce** invece di lasciare un link che non porta da nessuna parte;
- `npm run changelog` nello script `version`: usa il package manager del progetto;
- lo script `version` è un hook di `npm version`, quindi il changelog si rigenera al bump. Se il progetto non versiona così, copia solo `changelog`.

`CHANGELOG.md` è fra i file che il kit considera generati (`pre-file-guard.js`): va rigenerato con questo comando, non modificato a mano.
