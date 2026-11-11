// La suite storica (run.js): eseguita come processo figlio, così i suoi
// controlli contano nella copertura degli hook.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('harness storico: tutte le verifiche passano', () => {
  const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'run.js')], { encoding: 'utf8' });
  assert.match(out, /0 fallite/);
});
