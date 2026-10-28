const fs = require('fs');
const { config, readInput, context, isSpec } = require('./lib');

const input = readInput();
const filePath = (input.tool_input && input.tool_input.file_path) || '';
if (!/\.(?:ts|tsx)$/.test(filePath) || /\.d\.ts$/.test(filePath) || !fs.existsSync(filePath)) {
  process.exit(0);
}

const cfg = config();
const angular = /^angular/.test(cfg.preset);
const runner = cfg.test.runner;
const spec = isSpec(filePath);
const warnings = [];
const strip = (line) => line.replace(/\/\/.*$/, '').replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');

fs.readFileSync(filePath, 'utf8').split('\n').forEach((raw, i) => {
  const line = strip(raw);
  const at = (msg) => warnings.push(`riga ${i + 1}: ${msg}`);

  if (/\S\s\?\s[^?]*\s:\s/.test(line)) {
    at('operatore ternario (usa ??, || o if/else)');
  }
  if (/^\s*(?:\}\s*)?(?:else\s+)?if\s*\(.*\)\s*[^{\s(][^{]*;\s*$/.test(line)) {
    at('if/else senza graffe');
  }

  if (angular) {
    if (/\bconstructor\s*\(\s*[^)\s]/.test(line)) {
      at('constructor injection (usa inject())');
    }
    if (/allowSignalWrites/.test(line)) {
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
