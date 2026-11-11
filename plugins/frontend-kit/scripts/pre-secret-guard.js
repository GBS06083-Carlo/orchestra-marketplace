const { readInput, block } = require('./lib');

const input = readInput();
const toolInput = input.tool_input || {};
const filePath = toolInput.file_path || '';
const content = [toolInput.content, toolInput.new_string].filter((value) => typeof value === 'string').join('\n');
if (!content || /(?:^|\/)(?:node_modules|coverage|dist)\//.test(filePath)) {
  process.exit(0);
}

// Pattern ristretti per limitare i falsi positivi (testi i18n, DTO, mock con valori di esempio).
const patterns = [
  [/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/, 'chiave privata'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'access key AWS'],
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'token tipo "sk-..."'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'token GitHub'],
  [/\bglpat-[A-Za-z0-9_-]{20,}/, 'token GitLab'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'token Slack'],
  [/\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/, 'JWT'],
  // Un valore che è un percorso o un nome di file (`/`, estensione di sorgente) non è una
  // credenziale: `SECRET = 'pre-secret-guard.js'` non va bloccato.
  [/(?:password|passwd|secret|api[_-]?key|auth[_-]?token)['"]?\s*[:=]\s*(?!['"][^'"]*(?:\/|\.(?:js|ts|json|md|scss|css|html)['"]))['"][^'"\s${}]{12,}['"]/i, 'credenziale assegnata a una costante'],
];

const hit = patterns.find(([pattern]) => pattern.test(content));
if (hit) {
  block(`Blocco: il contenuto per ${filePath || 'il file'} sembra contenere un segreto (${hit[1]}). Usa una variabile d'ambiente o un segnaposto e non scrivere credenziali reali nei file del repository. Se è un falso positivo (valore fittizio), sostituisci il valore con un segnaposto evidente.`);
}
