const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const PLUGIN = path.resolve(__dirname, '..', '..', '..');
const ALIASES = ['haiku', 'sonnet', 'opus'];

/**
 * Elenca i file markdown con frontmatter di agenti e skill del plugin.
 * @returns {string[]} percorsi assoluti
 */
function definitions() {
  const agents = fs.readdirSync(path.join(PLUGIN, 'agents')).map(f => path.join(PLUGIN, 'agents', f));
  const skills = fs
    .readdirSync(path.join(PLUGIN, 'skills'))
    .map(d => path.join(PLUGIN, 'skills', d, 'SKILL.md'));
  return [...agents, ...skills];
}

/**
 * Legge il valore `model` dal frontmatter di un file.
 * @param {string} file percorso del file
 * @returns {string|null} valore dichiarato, null se assente
 */
function modelOf(file) {
  const head = fs.readFileSync(file, 'utf8').split('\n---')[0];
  const match = head.match(/^model:\s*(.+)$/m);
  return match && match[1].trim();
}

test('ogni agente e skill dichiara un alias di famiglia, mai un ID di modello fissato', () => {
  for (const file of definitions()) {
    assert.ok(ALIASES.includes(modelOf(file)), `${path.relative(PLUGIN, file)}: model deve essere ${ALIASES.join('|')}`);
  }
});
