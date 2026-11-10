const { config, readInput, pendingTests, exitUnlessConfigured } = require('./lib');

exitUnlessConfigured();

const pending = pendingTests(readInput().transcript_path);
if (pending.length > 0) {
  const cfg = config();
  const where = pending.includes('.') && pending.length === 1 ? '' : ` in: ${pending.join(', ')}`;
  const command = cfg.test?.command ?? 'i test del progetto';
  process.stdout.write(JSON.stringify({ systemMessage: `Hai modificato file sorgente senza lanciare i test dopo l'ultima modifica${where}. Esegui \`${command}\` (soglia di coverage: ${cfg.test.threshold}%).` }));
}
