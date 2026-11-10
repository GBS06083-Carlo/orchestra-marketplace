const fs = require('fs');
const { config, readInput, context, isSpec, isAngular, atLeast, ANGULAR_SINCE, exitUnlessConfigured } = require('./lib');

exitUnlessConfigured();

const input = readInput();
const filePath = (input.tool_input && input.tool_input.file_path) || '';
if (!/\.(?:ts|tsx)$/.test(filePath) || /\.d\.ts$/.test(filePath) || !fs.existsSync(filePath)) {
  process.exit(0);
}

const cfg = config();
const angular = isAngular(cfg);
const runner = cfg.test?.runner;
const spec = isSpec(filePath);
const warnings = [];
const strip = (line) => line.replace(/\/\/.*$/, '').replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');

// Un conditional type (`T extends U ? A : B`) ha la stessa forma di un ternario
// ma è l'unico modo di esprimere quel tipo: segnalarlo vieterebbe TypeScript.
// La regola riguarda le espressioni, quindi si salta il corpo di una
// dichiarazione di tipo, che può estendersi su più righe.
const TYPE_DECLARATION = /^\s*(?:export\s+)?(?:declare\s+)?(type|interface)\b/;
// Dichiarazione aperta: `{ kind, depth }`, dove depth è il saldo delle graffe.
// I due terminatori sono diversi e confonderli chiuderebbe una `interface` al
// primo membro, riaccendendo la regola in mezzo al corpo.
let openTypeDeclaration = null;

fs.readFileSync(filePath, 'utf8').split('\n').forEach((raw, i) => {
  const line = strip(raw);
  const at = (msg) => warnings.push(`riga ${i + 1}: ${msg}`);

  const opened = TYPE_DECLARATION.exec(line);
  const typePosition = openTypeDeclaration !== null || opened !== null;
  if (typePosition) {
    const kind = openTypeDeclaration ? openTypeDeclaration.kind : opened[1];
    const depth = (openTypeDeclaration ? openTypeDeclaration.depth : 0)
      + (line.match(/\{/g) || []).length
      - (line.match(/\}/g) || []).length;
    // La `interface` si chiude quando le graffe tornano in pari, il `type` al
    // primo punto e virgola fuori da una graffa aperta.
    const closed = kind === 'interface' ? depth <= 0 : depth <= 0 && /;\s*$/.test(line);
    openTypeDeclaration = closed ? null : { kind, depth };
  }

  if (!typePosition && /\S\s\?\s[^?]*\s:\s/.test(line)) {
    at('operatore ternario (usa ??, || o if/else)');
  }
  if (/^\s*(?:\}\s*)?(?:else\s+)?if\s*\(.*\)\s*[^{\s(][^{]*;\s*$/.test(line)) {
    at('if/else senza graffe');
  }

  if (angular) {
    if (/\bconstructor\s*\(\s*[^)\s]/.test(line)) {
      at('constructor injection (usa inject())');
    }
    // Rimosso in Angular 19: prima di allora è un'opzione legittima e
    // segnalarla sarebbe un falso positivo.
    if (/allowSignalWrites/.test(line) && atLeast(ANGULAR_SINCE.noAllowSignalWrites, cfg)) {
      at('allowSignalWrites è vietato');
    }
    if (/\bisDevMode\(\)/.test(line) && !/\bif\s*\(\s*isDevMode\(\)\s*\)/.test(line) && !/\bimport\b/.test(line)) {
      at('isDevMode() va usato solo come `if (isDevMode()) { ... }` diretto');
    }
  }

  if (spec) {
    if (/\bjasmine\./.test(line)) {
      at(`API Jasmine in un progetto ${runner} (usa ${runner === 'vitest' ? 'vi' : 'jest'}.*)`);
    }
    if (runner === 'vitest' && /\bjest\./.test(line)) {
      at('API Jest in un progetto Vitest (usa vi.*)');
    }
    if (runner === 'jest' && /\bvi\.(?:fn|spyOn|mock)/.test(line)) {
      at('API Vitest in un progetto Jest (usa jest.*)');
    }
  }
});

if (warnings.length > 0) {
  context('PostToolUse', `Convenzioni di codice violate in ${filePath}:\n${warnings.slice(0, 15).join('\n')}\nCorreggi solo se riguardano righe che hai scritto o modificato tu.`);
}
