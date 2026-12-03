const fs = require('fs');
const path = require('path');
const { config, readInput, exitUnlessConfigured, projectDir, testCommandPattern, normalizeTestCommand, parseLcov, TEST_STATE_FILE, TEST_LCOV_FILE } = require('./lib');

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
  const at = Date.now();
  const state = { at, passed, partial: normalized !== cfg.test.command, command: normalized };
  const coverage = readCoverage(at - (Number(input.duration_ms) || 0));
  if (coverage !== null) {
    state.coverage = coverage;
    state.threshold = cfg.test.threshold;
  }
  const file = path.join(projectDir(), TEST_STATE_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state));
}

/**
 * Legge la copertura scritta dal runner durante questa corsa.
 * Un lcov più vecchio dell'inizio del comando è di una corsa precedente e non vale.
 * @param {number} startedAt Istante di inizio del comando, in millisecondi.
 * @returns {{lines: number, branches: number, functions: number}|null} La copertura, o `null` se manca o non è di questa corsa.
 */
function readCoverage(startedAt) {
  const file = path.join(projectDir(), TEST_LCOV_FILE);
  try {
    if (fs.statSync(file).mtimeMs < startedAt) {
      return null;
    }
    return parseLcov(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

record(readInput());
