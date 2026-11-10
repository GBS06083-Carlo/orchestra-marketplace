const fs = require('fs');
const { config, readInput, context, projectOf, escapeRegExp, exitUnlessConfigured } = require('./lib');

exitUnlessConfigured();

const input = readInput();
const filePath = (input.tool_input && input.tool_input.file_path) || '';
if (!/\.(?:scss|css)$/.test(filePath) || !projectOf(filePath) || !fs.existsSync(filePath)) {
  process.exit(0);
}

const cfg = config();
const prefix = cfg.styles?.varPrefix;
const requireFallback = prefix && cfg.styles?.requireFallback;
const noFallback = requireFallback && new RegExp(String.raw`var\(\s*${escapeRegExp(prefix)}[\w-]+\s*\)`);
const warnings = [];
let inBlockComment = false;

fs.readFileSync(filePath, 'utf8').split('\n').forEach((raw, i) => {
  let line = raw;
  if (inBlockComment) {
    inBlockComment = !line.includes('*/');
    return;
  }
  if (/^\s*\/\*/.test(line) && !line.includes('*/')) {
    inBlockComment = true;
    return;
  }
  line = line.replace(/\/\*.*?\*\//g, '').replace(/\/\/.*$/, '');
  const at = (msg) => warnings.push(`riga ${i + 1}: ${msg}`);

  if (noFallback && noFallback.test(line)) {
    at(`var(${prefix}*) senza fallback (es. var(${prefix}spacing-large, 2rem))`);
  }

  if (/^\s*(?:--|\$)/.test(line)) {
    return;
  }
  // Una custom property o variabile SCSS è il posto in cui il valore literal
  // deve stare, anche quando è dichiarata sulla stessa riga della regola.
  let outsideVar = line.replace(/(?:--|\$)[\w-]+\s*:[^;}]*/g, '');
  let previous;
  do {
    previous = outsideVar;
    outsideVar = outsideVar.replace(/var\([^()]*\)/g, '');
  } while (outsideVar !== previous);
  if (/#[0-9a-fA-F]{3,8}\b/.test(outsideVar)) {
    at(prefix ? `colore hex hardcoded: usa una variabile var(${prefix}*) con fallback se esiste` : 'colore hex hardcoded: usa un token del design system se esiste');
  }
});

if (warnings.length > 0) {
  context('PostToolUse', `Convenzioni di styling violate in ${filePath}:\n${warnings.slice(0, 15).join('\n')}\nCorreggi solo le righe che hai scritto o modificato tu e conserva i var() annidati esistenti.`);
}
