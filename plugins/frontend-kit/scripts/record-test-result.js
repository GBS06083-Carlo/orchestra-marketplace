const fs = require('fs');
const { execFileSync } = require('child_process');
const path = require('path');
const { config, hasConfig, readInput, exitUnlessConfigured, testTargetDir, normalizeTestCommand, parseLcov, TEST_STATE_FILE, TEST_LCOV_FILE, TEST_LCOV_FALLBACK_FILE } = require('./lib');

exitUnlessConfigured();

// PostToolUse arriva per i comandi riusciti, PostToolUseFailure per gli altri.
const PASSED_BY_EVENT = { PostToolUse: true, PostToolUseFailure: false };

/**
 * Registra l'esito di un comando di test lanciato da Bash nel file di stato del
 * progetto, che il mod `kit-status` legge. Un comando conta solo se coincide
 * con `config.test.command`, o lo estende con argomenti (corsa parziale): un
 * comando che ne cita soltanto il nome non è un test e non deve sovrascrivere
 * l'esito di una corsa vera. Un test in background o interrotto non ha esito.
 * @param {object} input Payload dell'hook: evento, tool, comando ed esito.
 * @returns {void}
 */
function record(input) {
  const passed = PASSED_BY_EVENT[input.hook_event_name];
  const command = input.tool_input?.command;
  if (input.tool_name !== 'Bash' || passed === undefined || typeof command !== 'string') {
    return;
  }
  if (input.tool_input.run_in_background === true || input.tool_response?.interrupted === true) {
    return;
  }
  // In un workspace multi-repo il comando gira in un sottoprogetto: lo stato
  // va scritto lì, dove lo legge `kit-status`, e il comando atteso è il suo.
  const dir = testTargetDir(command, input.cwd);
  let cfg = config();
  if (hasConfig(dir)) {
    cfg = config(dir);
  }
  const testCommand = cfg.test?.command;
  if (typeof testCommand !== 'string' || testCommand === '') {
    return;
  }
  const normalized = normalizeTestCommand(command);
  const isFull = normalized === testCommand;
  if (!isFull && !normalized.startsWith(`${testCommand} `)) {
    return;
  }
  // `at` è l'inizio del comando: un file modificato mentre i test giravano rende l'esito vecchio.
  const at = Date.now() - (Number(input.duration_ms) || 0);
  const state = { at, passed, partial: !isFull, command: normalized };
  const head = currentHead(dir);
  if (head !== null) {
    state.head = head;
  }
  const coverage = readCoverage(at, dir);
  if (coverage !== null) {
    state.coverage = coverage;
    state.threshold = cfg.test.threshold;
  }
  writeState(state, dir);
}

/**
 * Commit corrente del progetto: se cambia dopo la corsa (commit, checkout, pull)
 * l'esito non vale più per l'albero che c'è ora.
 * @param {string} dir Cartella del progetto o del sottoprogetto.
 * @returns {string|null} L'hash di HEAD, o `null` fuori da un repository git.
 */
function currentHead(dir) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
    }).trim();
  } catch {
    return null;
  }
}

/**
 * Scrive il file di stato. Un errore di scrittura (cartella in sola lettura,
 * percorso occupato) non deve far fallire l'hook: smetterebbe di fare la guardia.
 * @param {object} state Stato da scrivere.
 * @param {string} dir Cartella del progetto o del sottoprogetto.
 * @returns {void}
 */
function writeState(state, dir) {
  const file = path.join(dir, TEST_STATE_FILE);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state));
  } catch {
    return;
  }
}

/**
 * Elenca dove può trovarsi l'lcov di una corsa: il file del kit, `coverage/lcov.info` e,
 * per i runner che scrivono in una cartella col nome del progetto (il builder Angular:
 * `coverage/<progetto>/lcov.info`), quello di ogni sottocartella di `coverage`.
 * @param {string} dir Cartella del progetto o del sottoprogetto.
 * @returns {string[]} Percorsi assoluti dei candidati, nell'ordine in cui provarli.
 */
function lcovCandidates(dir) {
  const candidates = [TEST_LCOV_FILE, TEST_LCOV_FALLBACK_FILE].map((candidate) => path.join(dir, candidate));
  let entries = [];
  try {
    entries = fs.readdirSync(path.join(dir, path.dirname(TEST_LCOV_FALLBACK_FILE)), { withFileTypes: true });
  } catch {
    return candidates;
  }
  entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .forEach((name) => candidates.push(path.join(dir, path.dirname(TEST_LCOV_FALLBACK_FILE), name, path.basename(TEST_LCOV_FALLBACK_FILE))));
  return candidates;
}

/**
 * Legge la copertura scritta dal runner durante questa corsa.
 * Prova il file del kit, poi `coverage/lcov.info`, poi `coverage/<progetto>/lcov.info`.
 * Un lcov più vecchio dell'inizio del comando è di una corsa precedente e non vale.
 * @param {number} startedAt Istante di inizio del comando, in millisecondi.
 * @param {string} dir Cartella del progetto o del sottoprogetto.
 * @returns {{lines: number, branches: number, functions: number}|null} La copertura, o `null` se manca o non è di questa corsa.
 */
function readCoverage(startedAt, dir) {
  for (const candidate of lcovCandidates(dir)) {
    const coverage = readLcov(candidate, startedAt);
    if (coverage !== null) {
      return coverage;
    }
  }
  return null;
}

/**
 * Legge un singolo file lcov se è di questa corsa.
 * @param {string} file Percorso assoluto del file lcov.
 * @param {number} startedAt Istante di inizio del comando, in millisecondi.
 * @returns {{lines: number, branches: number, functions: number}|null} La copertura, o `null` se il file manca, è vecchio o vuoto.
 */
function readLcov(file, startedAt) {
  try {
    if (fs.statSync(file).mtimeMs < startedAt) {
      return null;
    }
    return parseLcov(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const input = readInput();
if (typeof input === 'object' && input !== null) {
  record(input);
}
