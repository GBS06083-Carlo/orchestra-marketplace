const fs = require('fs');
const path = require('path');
const { config, readInput, exitUnlessConfigured, projectDir, testCommandPattern, normalizeTestCommand, TEST_STATE_FILE } = require('./lib');

exitUnlessConfigured();

// PostToolUse arriva per i comandi riusciti, PostToolUseFailure per gli altri.
const PASSED_BY_EVENT = { PostToolUse: true, PostToolUseFailure: false };

/**
 * Registra l'esito di un comando di test lanciato da Bash nel file di stato del
 * progetto, che il mod `kit-status` legge. Ignora tutto ciò che non è un test.
 * @param {object} input Payload dell'hook: evento, tool e comando.
 * @returns {void}
 */
function record(input) {
  const passed = PASSED_BY_EVENT[input.hook_event_name];
  const command = input.tool_input?.command;
  if (input.tool_name !== 'Bash' || passed === undefined || typeof command !== 'string') {
    return;
  }
  const cfg = config();
  const pattern = testCommandPattern(cfg);
  if (pattern === null || !pattern.test(command)) {
    return;
  }
  const normalized = normalizeTestCommand(command);
  const file = path.join(projectDir(), TEST_STATE_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ at: Date.now(), passed, partial: normalized !== cfg.test.command, command: normalized }));
}

record(readInput());
