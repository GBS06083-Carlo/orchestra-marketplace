const path = require('path');
const { execFileSync } = require('child_process');
const { withoutQuotedHeredocs, withoutQuotedText } = require('./shell-text');
const { docsToReview } = require('./docs-check');
const { config, projectDir, readInput, block, context, projectOf, resolveProject, pendingTests, isSpec, branchPolicy, hasConfig } = require('./lib');

const input = readInput();
const command = (input.tool_input && input.tool_input.command) || '';
// Si giudica ciò che la shell esegue: un `git push` dentro un heredoc quotato o una
// stringa citata è testo, non un comando.
const executed = withoutQuotedText(withoutQuotedHeredocs(command));

// `git` deve aprire un comando, non comparire in un testo: un heredoc che
// documenta `git push origin main` o un `echo` che lo cita non stanno pushando
// nulla. Si accettano quindi solo inizio stringa, separatore di comando o
// apertura di sottoshell, con l'eventuale prefisso di variabili d'ambiente.
const COMMAND_START = String.raw`(?:^|[;&|(\n]\s*|&&\s*|\|\|\s*)(?:\w+=\S*\s+)*`;
const match = executed.match(new RegExp(`${COMMAND_START}git\\s+(?:-C\\s+(\\S+)\\s+)?(commit|push)\\b`));
if (!match) {
  process.exit(0);
}

const cfg = config();
const base = path.resolve(input.cwd || projectDir(), match[1] || '.');
const project = projectOf(base);
if (!project) {
  process.exit(0);
}
const dir = resolveProject(project);
if (!hasConfig(dir)) {
  process.exit(0);
}
const label = project === '.' ? 'il progetto' : project;

// Blocchi: commit/push su un branch protetto; commit con sorgenti modificati e test non rilanciati.
// Override per un singolo comando, solo dopo conferma dell'utente: prefisso FE_KIT_ALLOW_PROTECTED_BRANCH=1.
const action = match[2];
const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();

let branch = '';
try {
  branch = git('branch', '--show-current');
} catch {
  process.exit(0);
}
// Elenco per azione: un branch può essere chiuso ai commit diretti e aperto al
// push, come fa una branch protection lato server. Si ripassa da branchPolicy
// invece di indicizzare direttamente: su una config arrivata in forma di array
// l'indicizzazione darebbe undefined, e una guardia che si spegne in silenzio
// è peggio di una che blocca di troppo.
const protectedBranches = branchPolicy(cfg.git.protectedBranches)[action];

// Per un commit conta il branch su cui si lavora; per un push conta quello che
// il comando scrive, che è un'altra cosa: `git push origin --delete vecchio`
// eseguito da main non tocca main. Guardare il branch corrente bloccava la
// manutenzione ordinaria dei branch remoti, e un blocco che scatta a vuoto è un
// blocco che verrà disattivato.
function pushTargets() {
  // `--tags` pubblica i soli tag: nessun branch viene scritto.
  if (/\s--tags\b/.test(command)) {
    return [];
  }
  // Si riparte dal punto in cui il comando è stato riconosciuto, così i due
  // non possono disaccordare su quale `git push` stiano guardando.
  const args = command
    .slice(match.index + match[0].length)
    .split(/[;&|\n]/)[0]
    .trim()
    .split(/\s+/)
    .filter((arg) => arg && !/^-/.test(arg));

  // Il primo non-flag è il remote, i successivi sono refspec. Senza refspec il
  // push segue la configurazione del branch corrente.
  const refspecs = args.slice(1);
  if (refspecs.length === 0) {
    return [branch];
  }
  // `src:dst` scrive su dst; `:dst` lo cancella; un nome nudo scrive su se stesso.
  return refspecs
    .filter((ref) => !/^refs\/tags\//.test(ref))
    .map((ref) => (ref.includes(':') ? ref.split(':').pop() : ref))
    .map((ref) => ref.replace(/^refs\/heads\//, ''))
    .filter(Boolean);
}

const targets = action === 'push' ? pushTargets() : [branch];
const hit = targets.find((target) => protectedBranches.includes(target));

if (hit && !/\bFE_KIT_ALLOW_PROTECTED_BRANCH=1\b/.test(command)) {
  const where = action === 'push' ? `verso "${hit}"` : `mentre sei su "${hit}"`;
  block(`Blocco: git ${action} su ${label} ${where}, che è un branch protetto. Lavora su un branch dedicato; se è voluto, chiedi conferma all'utente e ripeti il comando con il prefisso FE_KIT_ALLOW_PROTECTED_BRANCH=1.`);
}
if (action === 'push') {
  process.exit(0);
}
if (pendingTests(input.transcript_path).includes(project)) {
  block(`Blocco: in ${label} hai modificato file sorgente senza rilanciare i test dopo l'ultima modifica. Esegui la completion-gate (\`${cfg.test.command}\`, coverage ≥ ${cfg.test.threshold}%, \`${cfg.lint}\`) e ripeti il commit.`);
}

let files = [];
try {
  files = git('diff', '--cached', '--name-only').split('\n').filter(Boolean);
} catch {
  process.exit(0);
}

const reminders = [];
const touches = (pattern) => files.some((file) => pattern.test(file));

if (cfg.i18n?.dir && touches(new RegExp(`${cfg.i18n.dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/[^/]*\\.json$`))) {
  reminders.push('File i18n nel commit: verifica la parità dei locale con la skill i18n-sync.');
}
if (touches(/\.(?:ts|tsx|js|jsx|vue|svelte)$/) && !files.some(isSpec)) {
  reminders.push(`Codice senza spec nel commit: conferma di aver lanciato \`${cfg.test.command}\` e che la coverage sia ≥ ${cfg.test.threshold}%.`);
}
if (touches(/\.(?:html|scss|css|vue|svelte|tsx|jsx)$/)) {
  reminders.push('UI toccata: esegui la skill accessibility-check (WCAG 2.2 AA e attributi di accessibilità tradotti).');
}
if (cfg.docs?.jsdoc && touches(/\.(?:ts|tsx|js|jsx)$/)) {
  reminders.push('JSDoc sui metodi nuovi o modificati, con la skill docs-update.');
}

const stale = docsToReview(dir, files, cfg);
if (stale.length > 0) {
  const cited = stale.map(({ doc, files: names }) => `${doc} (cita ${names.join(', ')})`).join('; ');
  reminders.push(`Documenti che citano file di questo commit e non sono nel commit: ${cited}. Se il comportamento che descrivono è cambiato, aggiornali (skill docs-update, agente docs-keeper) e aggiungili al commit; se no, lascia stare. La documentazione generata si rigenera solo in release.`);
}

if (reminders.length > 0) {
  context('PreToolUse', `Promemoria pre-commit per ${label} (${files.length} file staged):\n- ${reminders.join('\n- ')}`);
}
