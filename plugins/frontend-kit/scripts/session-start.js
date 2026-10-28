const { execFileSync } = require('child_process');
const { config, isConfigured, context, resolveProject, CONFIG_FILE } = require('./lib');

if (!isConfigured()) {
  context('SessionStart', `frontend-kit è attivo ma il progetto non ha ${CONFIG_FILE}: gli hook stanno usando i default (preset angular-jest, pnpm, Jest al 95%). Esegui la skill fe-kit-init per generare la configurazione reale del progetto.`);
}

const cfg = config();
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

const rows = cfg.subprojects.map((project) => {
  const dir = resolveProject(project);
  const label = project === '.' ? 'progetto' : project;
  try {
    const branch = git(dir, 'rev-parse', '--abbrev-ref', 'HEAD');
    const dirty = git(dir, 'status', '--porcelain').split('\n').filter(Boolean).length;
    return `- ${label}: ${branch}, ${dirty === 0 ? 'pulito' : `${dirty} file modificati`}`;
  } catch {
    return `- ${label}: stato git non disponibile`;
  }
});

const multi = cfg.subprojects.length > 1;
context('SessionStart', `frontend-kit (preset ${cfg.preset}, ${cfg.packageManager}, ${cfg.test.runner} ≥ ${cfg.test.threshold}%)${multi ? ' — workspace multi-repo: usa sempre `git -C <sottoprogetto>`' : ''}\n${rows.join('\n')}`);
