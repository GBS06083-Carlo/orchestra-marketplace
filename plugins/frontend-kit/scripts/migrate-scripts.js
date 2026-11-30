// Allinea gli script del package.json al package manager del progetto, per la
// skill frontend-kit:doctor.
//
//   status   elenca le correzioni proposte per ogni sottoprogetto, senza scrivere
//   apply    le applica
//
// Nessuna scrittura senza `apply`: la skill lo lancia solo dopo la conferma
// dell'utente.
const { config, resolveProject, planPackageScripts, migratePackageScripts } = require('./lib');

const ACTIONS = {
  status: (project, label, packageManager) => planPackageScripts(resolveProject(project), packageManager, label)?.changes ?? [],
  apply: (project, label, packageManager) => migratePackageScripts(resolveProject(project), packageManager, label),
};

const action = ACTIONS[process.argv[2]];
if (!action) {
  process.stderr.write('Uso: migrate-scripts.js status|apply\n');
  process.exit(2);
}

const cfg = config();
const changes = (cfg.subprojects ?? []).flatMap((project) => action(project, project === '.' ? 'progetto' : project, cfg.packageManager));
process.stdout.write(`${JSON.stringify({ changes }, null, 2)}\n`);
