const { config, readInput, pendingTests } = require('./lib');

const pending = pendingTests(readInput().transcript_path);
if (pending.length > 0) {
  const cfg = config();
  const where = pending.includes('.') && pending.length === 1 ? '' : ` in: ${pending.join(', ')}`;
  process.stdout.write(JSON.stringify({ systemMessage: `Hai modificato file sorgente senza lanciare i test dopo l'ultima modifica${where}. Esegui \`${cfg.test.command}\` (soglia di coverage: ${cfg.test.threshold}%).` }));
}
