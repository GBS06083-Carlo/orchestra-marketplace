const os = require('os');
const path = require('path');
const { config, hasConfig, isWithin, projectDir, readInput, block, escapeRegExp } = require('./lib');

const input = readInput();
const toolInput = input.tool_input || {};
const command = toolInput.command || '';

// Il progetto che governa il comando non è sempre quello della sessione: un
// `cd` verso un altro progetto (o un comando lanciato in una cartella nuova,
// che sta per diventare un progetto) va giudicato con la sua config. Si legge
// solo un `cd` iniziale unico; con più `cd` o un percorso non risolvibile si
// resta sulla config della sessione, cioè sul caso più restrittivo di prima.
function commandDir(source, cwd) {
  const cds = source.match(/(?:^|[;&|(\n]\s*)cd\b/g) || [];
  const lead = /^\s*cd\s+(?:"([^"$`]+)"|'([^']+)'|([^\s"'$`;&|()]+))\s*(?:&&|;|\n)/.exec(source);
  if (cds.length !== 1 || !lead) {
    return cwd;
  }
  const raw = lead[1] || lead[2] || lead[3];
  return path.resolve(cwd, raw.replace(/^~(?=\/|$)/, os.homedir()));
}

const session = projectDir();
const target = commandDir(command, input.cwd || session);
// Le regole di progetto valgono solo nel progetto che governa il comando (con
// la sua config). I comandi distruttivi valgono sempre, con o senza config.
const governed = isWithin(target, session) || hasConfig(target);
const cfg = config(!isWithin(target, session) && hasConfig(target) ? target : session);
// Inizio di un comando: inizio stringa, separatore, newline, apertura di
// sottoshell o di sostituzione — backtick inclusi, che eseguono quanto `$(...)`.
const seg = String.raw`(?:^|[;&|(\n` + '`' + String.raw`]\s*|&&\s*|\|\|\s*)(?:rtk\s+)?`;
const re = (body) => new RegExp(seg + body);

// Il corpo di un heredoc quotato (`<<'EOF'`) è letterale: nessuna espansione,
// nessuna esecuzione. Documentare un comando distruttivo nel messaggio di una
// PR non è eseguirlo, e un blocco che scatta su ciò che stai scrivendo invece
// che su ciò che stai eseguendo è un blocco che verrà disattivato.
//
// Solo quotato: `<<EOF` nudo espande `$(...)`, quindi il suo corpo resta sotto
// esame. E solo se il delimitatore non va a un interprete, perché lì il corpo
// È lo script — `bash <<'EOF'` esegue tutto quello che contiene.
const INTERPRETER = /\b(?:(?:ba|z|k|da|fi)?sh|python3?|node|perl|ruby|xargs|eval|sudo)\b/;

function withoutQuotedHeredocs(source) {
  return source.replace(
    /<<-?\s*(['"])(\w+)\1([^\n]*)\n([\s\S]*?)^\s*\2\s*$/gm,
    (whole, quote, delimiter, rest, body, offset) => {
      // L'intera riga di apertura: ciò che precede il `<<` dice a chi va il
      // corpo, ciò che segue può ridirigerlo altrove (`<<'EOF' | bash`).
      const opener = source.slice(0, offset).split('\n').pop() + rest;
      if (INTERPRETER.test(opener)) {
        return whole;
      }
      // Si conservano le righe, così i numeri e i confini dei comandi restano
      // quelli del comando originale.
      return whole.replace(body, body.replace(/[^\n]/g, ' '));
    },
  );
}

// Una stringa quotata è un argomento, non un comando: il corpo di `--body
// "..."` o di `-m "..."` viene passato, non eseguito. Si svuota quindi il
// contenuto delle stringhe, conservandone la lunghezza perché i confini fra
// comandi restino dove sono.
//
// Gli apici singoli sono letterali e si svuotano interi. Nei doppi apici
// sopravvivono le sostituzioni — `$(...)` e i backtick vengono eseguiti anche
// lì dentro — quindi quelle si conservano e solo il resto viene svuotato.
const SUBSTITUTION = new RegExp(String.raw`\$\([\s\S]*?\)|` + '`[^`]*`', 'g');

function maskDoubleQuoted(whole, blank) {
  const inner = whole.slice(1, -1);
  SUBSTITUTION.lastIndex = 0;
  let masked = '';
  let cursor = 0;
  let found = SUBSTITUTION.exec(inner);
  while (found !== null) {
    masked += blank(inner.slice(cursor, found.index)) + found[0];
    cursor = found.index + found[0].length;
    found = SUBSTITUTION.exec(inner);
  }
  return `"${masked}${blank(inner.slice(cursor))}"`;
}

function withoutQuotedText(source) {
  const blank = (text) => text.replace(/[^\n]/g, ' ');
  return source
    .replace(/'[^'\n]*'/g, (whole) => `'${blank(whole.slice(1, -1))}'`)
    .replace(/"(?:\\.|[^"\\\n])*"/g, (whole) => maskDoubleQuoted(whole, blank));
}

// Ciò che viene davvero eseguito: è su questo che si giudicano i comandi
// distruttivi. Il testo citato resta nel `command` originale, che continua a
// servire per il resto (override, confronto con i nomi delle credenziali).
const executed = withoutQuotedText(withoutQuotedHeredocs(command));

const MANAGERS = ['pnpm', 'npm', 'yarn', 'bun'];
// Senza `packageManager` dichiarato non si sa quale gestore vietare: nessun blocco.
const forbidden = cfg.packageManager ? MANAGERS.filter((m) => m !== cfg.packageManager) : [];
if (governed && forbidden.length > 0) {
  const npmLike = forbidden.filter((m) => m === 'npm').map(() => String.raw`(?:npm|npx)\s+(?:install|i|ci|add|run|test|start)\b`);
  const others = forbidden.filter((m) => m !== 'npm').map((m) => String.raw`${escapeRegExp(m)}\b`);
  // Su `executed`, non su `command`: un `"npm install"` citato in un grep o in
  // un messaggio non è un comando, e bloccarlo è un falso positivo.
  const hit = [...npmLike, ...others].some((body) => re(body).test(executed));
  if (hit) {
    block(`Blocco: in questo progetto si usa solo ${cfg.packageManager}. Usa il comando ${cfg.packageManager} equivalente.`);
  }
}

// Un `rm` ricorsivo è troppo ampio quando il bersaglio è la radice, la home o
// un percorso a un solo segmento sotto di esse: `rm -rf /*` e `rm -rf ~/*`
// cancellano quanto `rm -rf /`, ma un `*` finale non è un confine di parola e
// sfuggiva al controllo puramente testuale. Si ragiona quindi sui bersagli.
// `m`: un comando può stare su una riga qualsiasi (heredoc passato a un
// interprete, script multilinea), e senza il flag `$` ancorerebbe alla sola
// fine della stringa, lasciando sfuggire tutte le righe precedenti.
const RM_RECURSIVE = new RegExp(String.raw`(?:^|[;&|(\n` + '`' + String.raw`]\s*)(?:sudo\s+)?rm\s+((?:-[a-zA-Z]+\s+)*)(.*)$`, 'm');

function tooBroad(target) {
  const clean = target.replace(/^['"]|['"]$/g, '');
  if (clean === '' || /^-/.test(clean)) {
    return false;
  }
  // Un glob intermedio (`/home/*/dati`) espande a bersagli ignoti: non è valutabile.
  const stem = clean.replace(/\/+\*?$/, '');
  if (/\*/.test(stem)) {
    return true;
  }
  if (/(?:^|\/)\.\.(?:\/|$)/.test(stem)) {
    return true;
  }
  const home = /^~(?:\/|$)/.test(stem);
  const absolute = stem.startsWith('/');
  if (!home && !absolute) {
    // Relativo: pericoloso solo se è la cartella corrente o un glob nudo.
    return stem === '.' || stem === '';
  }
  const depth = stem.replace(/^~/, '').split('/').filter(Boolean).length;
  return depth < 2;
}

function destructiveRm(source) {
  const match = RM_RECURSIVE.exec(source);
  if (!match) {
    return false;
  }
  const [, flags, rest] = match;
  if (!/[rR]/.test(flags)) {
    return false;
  }
  return rest
    .split(/[;&|\n`]/)[0]
    .split(/\s+/)
    .filter(Boolean)
    .some(tooBroad);
}

// Ogni regola è ancorata a un inizio di comando — `seg` copre inizio stringa,
// separatore, apertura di sottoshell e sostituzione. Un confine di parola non
// basta: bloccherebbe `echo "git push --force"`, dove il comando eseguito è
// `echo`. Una sostituzione `$(...)` apre un comando vero, quindi resta coperta.
const destructive = [
  [destructiveRm, 'rm ricorsivo su percorso troppo ampio (radice, home o primo livello)'],
  [re(String.raw`git\s+(?:-C\s+\S+\s+)?clean\s+-[a-zA-Z]*f`), 'git clean -f'],
  [re(String.raw`chmod\s+-R\s+777\b`), 'chmod -R 777'],
  [re(String.raw`git\s+(?:-C\s+\S+\s+)?push\b[^;&|\n]*(?:--force\b|--force-with-lease\b|\s-f\b)`), 'git push --force'],
  [re(String.raw`git\s+(?:-C\s+\S+\s+)?reset\s+--hard\b`), 'git reset --hard'],
];
for (const [check, label] of destructive) {
  if (typeof check === 'function' ? check(executed) : check.test(executed)) {
    block(`Blocco: comando distruttivo (${label}). Indica percorsi precisi oppure chiedi conferma all'utente.`);
  }
}

// Qui il confronto resta sulla sottostringa, al contrario di pre-file-guard che
// ancora al nome del file: un comando è testo libero — redirezioni, pipe,
// sostituzioni — e non offre un nome da confrontare. Il costo dei due errori è
// asimmetrico: un falso positivo fa riformulare un comando, un falso negativo
// stampa una credenziale in chiaro nel transcript.
// L'attribuzione AI non entra in commit né in richieste di merge quando il
// progetto la vieta (`git.noAiAttribution`). La regola sta anche nelle
// istruzioni, ma il modello può ignorarla: qui la guardia la fa rispettare.
// Il messaggio è testo citato, quindi si cerca nel comando originale; il tipo
// di comando si riconosce su quello eseguito, dove il testo citato è vuoto.
const ATTRIBUTION = /Co-Authored-By:\s*\S[^\n]*<[^>\n]+@[^>\n]+>|Generated with \[?Claude Code\]?/i;
const writesMessage = re(String.raw`git\s+(?:-C\s+\S+\s+)?commit\b`).test(executed)
  || re(String.raw`gh\s+pr\s+(?:create|edit)\b`).test(executed);
if (governed && cfg.git.noAiAttribution && writesMessage && ATTRIBUTION.test(command)) {
  block(`Blocco: il progetto vieta l'attribuzione AI in commit e richieste di merge (git.noAiAttribution). Rimuovi il trailer Co-Authored-By o il footer "Generated with Claude Code" e riprova.`);
}

const credentials = cfg.credentials ?? [];
if (governed && credentials.length > 0) {
  const names = credentials.map(escapeRegExp).join('|');
  if (new RegExp(String.raw`\b(?:cat|less|more|head|tail|grep|rg|sed|awk|cp|mv|base64|open)\b[^;&|]*(?:${names})`).test(command)) {
    block(`Blocco: i file dichiarati in credentials (${credentials.join(', ')}) non vanno letti, stampati o copiati.`);
  }
}

// Senza comando di test o gestore dichiarati non si riconosce un test lanciato.
const testWord = cfg.test?.command ? String(cfg.test.command).trim().split(/\s+/).pop() : null;
const testPattern = cfg.packageManager && testWord
  ? new RegExp(String.raw`\b${escapeRegExp(cfg.packageManager)}\s+(?:run\s+)?${escapeRegExp(testWord)}\b`, 'g')
  : null;
const tests = testPattern ? command.match(testPattern) || [] : [];
const background = toolInput.run_in_background === true || /&\s*$/.test(command.trim()) || /(?<![&>])&(?![&>])/.test(command);
if (governed && tests.length > 0 && (background || tests.length > 1)) {
  block(`Blocco: mai test concorrenti o in background. Lancia un solo \`${cfg.test.command}\` per volta, in foreground, e attendi la fine.`);
}
