// Ambiente di prova condiviso: una cartella di progetto temporanea e un
// `graphify` finto sul PATH, così i moduli che lo chiamano non toccano la
// macchina reale. Ogni file di test gira in un proprio processo, quindi il
// PATH impostato qui non si propaga agli altri.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `fk-${prefix}-`));
}

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

// Finto graphify: `--version`, `update` (scrive un grafo con un nodo orfano),
// `cluster-only`. Con FAKE_GRAPHIFY_FAIL=1 esce con errore.
function installFakeGraphify() {
  const bin = tmpDir('bin');
  const script = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
if (process.env.FAKE_GRAPHIFY_FAIL === '1') { console.error('boom'); process.exit(3); }
if (args[0] === 'cluster-only' && process.env.FAKE_CLUSTER_FAIL === '1') { console.error('cluster boom'); process.exit(4); }
if (args[0] === '--version') { console.log('graphify 9.9.9'); process.exit(0); }
if (args[0] === 'update') {
  fs.mkdirSync('graphify-out', { recursive: true });
  fs.writeFileSync('graphify-out/graph.json', JSON.stringify({
    nodes: [{ id: 'a', source_file: 'src/a.ts' }, { id: 'ghost' }],
    links: [{ source: 'a', target: 'ghost' }],
  }));
}
process.exit(0);
`;
  const file = path.join(bin, 'graphify');
  fs.writeFileSync(file, script);
  fs.chmodSync(file, 0o755);
  process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;
  return bin;
}

module.exports = { tmpDir, writeFile, installFakeGraphify };

// Finti eseguibili sul PATH: { nome: 'testo da stampare' }. Il testo viene
// stampato così com'è, e con FAKE_<NOME>_FAIL=1 il comando esce con errore.
function installFakeBin(commands) {
  const bin = tmpDir('bin2');
  for (const [name, output] of Object.entries(commands)) {
    const file = path.join(bin, name);
    const body = `#!/usr/bin/env node
if (process.env.FAKE_${name.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_FAIL === '1') { console.error('fail'); process.exit(1); }
process.stdout.write(${JSON.stringify(output)});
`;
    fs.writeFileSync(file, body);
    fs.chmodSync(file, 0o755);
  }
  process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;
  return bin;
}

module.exports.installFakeBin = installFakeBin;
