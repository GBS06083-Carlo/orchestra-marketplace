const { config, readInput, block, escapeRegExp } = require('./lib');

const input = readInput();
const toolInput = input.tool_input || {};
const command = toolInput.command || '';
const cfg = config();
const seg = String.raw`(?:^|[;&|(]\s*|&&\s*|\|\|\s*)(?:rtk\s+)?`;
const re = (body) => new RegExp(seg + body);

const MANAGERS = ['pnpm', 'npm', 'yarn', 'bun'];
const forbidden = MANAGERS.filter((m) => m !== cfg.packageManager);
if (forbidden.length > 0) {
  const npmLike = forbidden.filter((m) => m === 'npm').map(() => String.raw`(?:npm|npx)\s+(?:install|i|ci|add|run|test|start)\b`);
  const others = forbidden.filter((m) => m !== 'npm').map((m) => String.raw`${escapeRegExp(m)}\b`);
  const hit = [...npmLike, ...others].some((body) => re(body).test(command));
  if (hit) {
    block(`Blocco: in questo progetto si usa solo ${cfg.packageManager}. Usa il comando ${cfg.packageManager} equivalente.`);
  }
}

// Un `rm` ricorsivo è troppo ampio quando il bersaglio è la radice, la home o
// un percorso a un solo segmento sotto di esse: `rm -rf /*` e `rm -rf ~/*`
// cancellano quanto `rm -rf /`, ma un `*` finale non è un confine di parola e
// sfuggiva al controllo puramente testuale. Si ragiona quindi sui bersagli.
const RM_RECURSIVE = /(?:^|[;&|(]\s*)(?:sudo\s+)?rm\s+((?:-[a-zA-Z]+\s+)*)(.*)$/;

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

function destructiveRm(command) {
  const match = RM_RECURSIVE.exec(command);
  if (!match) {
    return false;
  }
  const [, flags, rest] = match;
  if (!/[rR]/.test(flags)) {
    return false;
  }
  return rest
    .split(/[;&|]/)[0]
    .split(/\s+/)
    .filter(Boolean)
    .some(tooBroad);
}

const destructive = [
  [destructiveRm, 'rm ricorsivo su percorso troppo ampio (radice, home o primo livello)'],
  [/\bgit\s+(?:-C\s+\S+\s+)?clean\s+-[a-zA-Z]*f/, 'git clean -f'],
  [/\bchmod\s+-R\s+777\b/, 'chmod -R 777'],
  [/\bgit\s+(?:-C\s+\S+\s+)?push\b.*(?:--force\b|--force-with-lease\b|\s-f\b)/, 'git push --force'],
  [/\bgit\s+(?:-C\s+\S+\s+)?reset\s+--hard\b/, 'git reset --hard'],
];
for (const [check, label] of destructive) {
  if (typeof check === 'function' ? check(command) : check.test(command)) {
    block(`Blocco: comando distruttivo (${label}). Indica percorsi precisi oppure chiedi conferma all'utente.`);
  }
}

// Qui il confronto resta sulla sottostringa, al contrario di pre-file-guard che
// ancora al nome del file: un comando è testo libero — redirezioni, pipe,
// sostituzioni — e non offre un nome da confrontare. Il costo dei due errori è
// asimmetrico: un falso positivo fa riformulare un comando, un falso negativo
// stampa una credenziale in chiaro nel transcript.
if (cfg.credentials.length > 0) {
  const names = cfg.credentials.map(escapeRegExp).join('|');
  if (new RegExp(String.raw`\b(?:cat|less|more|head|tail|grep|rg|sed|awk|cp|mv|base64|open)\b[^;&|]*(?:${names})`).test(command)) {
    block(`Blocco: i file dichiarati in credentials (${cfg.credentials.join(', ')}) non vanno letti, stampati o copiati.`);
  }
}

const testWord = String(cfg.test.command).trim().split(/\s+/).pop();
const testPattern = new RegExp(String.raw`\b${escapeRegExp(cfg.packageManager)}\s+(?:run\s+)?${escapeRegExp(testWord)}\b`, 'g');
const tests = command.match(testPattern) || [];
const background = toolInput.run_in_background === true || /&\s*$/.test(command.trim()) || /(?<![&>])&(?![&>])/.test(command);
if (tests.length > 0 && (background || tests.length > 1)) {
  block(`Blocco: mai test concorrenti o in background. Lancia un solo \`${cfg.test.command}\` per volta, in foreground, e attendi la fine.`);
}
