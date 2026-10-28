const { config, readInput, block, escapeRegExp } = require('./lib');

const input = readInput();
const command = (input.tool_input && input.tool_input.command) || '';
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

const destructive = [
  [/\brm\s+(?:-[a-zA-Z]*\s+)*-[a-zA-Z]*[rR][a-zA-Z]*\s+(?:\S+\s+)*(?:\*|\/|~|\.|\.\.)(?:\s|$)/, 'rm ricorsivo con wildcard o percorso troppo ampio'],
  [/\bgit\s+(?:-C\s+\S+\s+)?clean\s+-[a-zA-Z]*f/, 'git clean -f'],
  [/\bchmod\s+-R\s+777\b/, 'chmod -R 777'],
  [/\bgit\s+(?:-C\s+\S+\s+)?push\b.*(?:--force\b|--force-with-lease\b|\s-f\b)/, 'git push --force'],
  [/\bgit\s+(?:-C\s+\S+\s+)?reset\s+--hard\b/, 'git reset --hard'],
];
for (const [pattern, label] of destructive) {
  if (pattern.test(command)) {
    block(`Blocco: comando distruttivo (${label}). Indica percorsi precisi oppure chiedi conferma all'utente.`);
  }
}

if (cfg.credentials.length > 0) {
  const names = cfg.credentials.map(escapeRegExp).join('|');
  if (new RegExp(String.raw`\b(?:cat|less|more|head|tail|grep|rg|sed|awk|cp|mv|base64|open)\b[^;&|]*(?:${names})`).test(command)) {
    block(`Blocco: i file dichiarati in credentials (${cfg.credentials.join(', ')}) non vanno letti, stampati o copiati.`);
  }
}

const testWord = String(cfg.test.command).trim().split(/\s+/).pop();
const testPattern = new RegExp(String.raw`\b${escapeRegExp(cfg.packageManager)}\s+(?:run\s+)?${escapeRegExp(testWord)}\b`, 'g');
const tests = command.match(testPattern) || [];
const background = input.tool_input.run_in_background === true || /&\s*$/.test(command.trim()) || /(?<![&>])&(?![&>])/.test(command);
if (tests.length > 0 && (background || tests.length > 1)) {
  block(`Blocco: mai test concorrenti o in background. Lancia un solo \`${cfg.test.command}\` per volta, in foreground, e attendi la fine.`);
}
