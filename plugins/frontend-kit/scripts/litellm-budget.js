// Budget del team sul proxy LiteLLM, per il mod `kit-status`.
//
// Come l'avvio di sessione per gli strumenti, non interroga mai la rete da
// dentro un hook: se la cache è scaduta lancia in background se stesso con
// `--refresh`, che chiede il budget al proxy e riscrive `litellm.json`. Il
// risultato arriva al turno successivo.
//
// Nella cache finiscono solo numeri. `/team/info` restituisce anche le email dei
// membri e la chiave arriva dall'ambiente: nessuna delle due viene scritta.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { exitUnlessConfigured } = require('./lib');
const { CACHE_DIR } = require('./toolchain');

const CACHE_FILE = path.join(CACHE_DIR, 'litellm.json');
const LOCK_FILE = path.join(CACHE_DIR, 'litellm.lock');
const MINUTE = 60 * 1000;
const TTL = 5 * MINUTE;
const LOCK_TTL = 2 * MINUTE;
const REQUEST_TIMEOUT = 8000;
const DURATION_MS = { s: 1000, m: MINUTE, h: 60 * MINUTE, d: 24 * 60 * MINUTE };
// Con meno di un giorno di finestra trascorsa un'estrapolazione lineare esagera: un lunedì mattina darebbe il quadruplo del reale.
const MIN_ELAPSED = DURATION_MS.d;

/**
 * @param {unknown} value Valore non verificato.
 * @returns {boolean} `true` se è un oggetto semplice (non array, non null).
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value Valore non verificato.
 * @returns {boolean} `true` se è un numero finito.
 */
function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Legge dall'ambiente dove e con cosa parlare al proxy. Senza `ANTHROPIC_BASE_URL`
 * il progetto non passa da un gateway: non c'è niente da chiedere.
 * @param {Record<string, string|undefined>} env Variabili d'ambiente.
 * @returns {{ base: string, token: string }|null} Indirizzo (senza `/` finale) e chiave, o `null` se mancano o l'indirizzo non è http(s).
 */
function credentials(env) {
  const token = env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY;
  if (!env.ANTHROPIC_BASE_URL || !token) {
    return null;
  }
  try {
    const { protocol } = new URL(env.ANTHROPIC_BASE_URL);
    if (protocol !== 'http:' && protocol !== 'https:') {
      return null;
    }
  } catch {
    return null;
  }
  return { base: env.ANTHROPIC_BASE_URL.replace(/\/+$/, ''), token };
}

/**
 * @param {unknown} text Durata nel formato di LiteLLM (`30s`, `15m`, `12h`, `7d`).
 * @returns {number|null} La durata in millisecondi, o `null` se il formato non è riconosciuto (per esempio `1mo`, che dipende dal calendario).
 */
function durationMs(text) {
  const match = /^(\d+)([smhd])$/.exec(String(text));
  if (!match) {
    return null;
  }
  return Number(match[1]) * DURATION_MS[match[2]];
}

/**
 * Estrae il budget dalla risposta di `/team/info`. La risposta non è verificata.
 * @param {unknown} info Risposta del proxy, già interpretata come JSON.
 * @returns {{ spend: number, max: number, resetAt: number|null, windowMs: number|null }|null} Il budget; `null` se il team non ne ha uno o la forma è sbagliata.
 */
function teamBudget(info) {
  if (!isRecord(info) || !isRecord(info.team_info)) {
    return null;
  }
  const team = info.team_info;
  if (!isNumber(team.max_budget) || team.max_budget <= 0 || !isNumber(team.spend)) {
    return null;
  }
  let resetAt = Date.parse(team.budget_reset_at);
  if (Number.isNaN(resetAt)) {
    resetAt = null;
  }
  return { spend: team.spend, max: team.max_budget, resetAt, windowMs: durationMs(team.budget_duration) };
}

/**
 * Estrapolazione lineare della spesa a fine finestra. È un'ipotesi, non una
 * previsione: ignora notti e fine settimana.
 * @param {{ spend: number, resetAt: number|null, windowMs: number|null }} budget Budget del team.
 * @param {number} now Istante corrente, in millisecondi.
 * @returns {number|null} La spesa prevista, arrotondata; `null` se la finestra non si conosce, è trascorsa da meno di un giorno, o è già finita (il proxy non ha ancora azzerato il contatore).
 */
function projectedSpend(budget, now) {
  if (budget.resetAt === null || budget.windowMs === null) {
    return null;
  }
  const elapsed = now - (budget.resetAt - budget.windowMs);
  if (elapsed < MIN_ELAPSED || elapsed > budget.windowMs) {
    return null;
  }
  return Math.round((budget.spend / elapsed) * budget.windowMs);
}

/**
 * Chiede un endpoint al proxy.
 * @param {{ base: string, token: string }} creds Indirizzo e chiave.
 * @param {string} endpoint Percorso, con l'eventuale query string.
 * @returns {Promise<unknown>} Il JSON della risposta, o `null` se lo stato non è 2xx o il corpo non è JSON.
 */
async function getJson(creds, endpoint) {
  const response = await fetch(`${creds.base}${endpoint}`, {
    headers: { Authorization: `Bearer ${creds.token}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
  });
  if (!response.ok) {
    return null;
  }
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Legge dal proxy il budget del team a cui appartiene la chiave in uso: il team
 * si ricava da `/key/info`, non si dichiara.
 * @param {Record<string, string|undefined>} env Variabili d'ambiente.
 * @param {number} now Istante corrente, in millisecondi.
 * @returns {Promise<{ spend: number, max: number, resetAt: number|null, projected: number|null, keyBlocked: boolean }|null>} Il budget; `null` se manca la configurazione, la rete non risponde, la chiave non ha un team o il team non ha un budget.
 */
async function fetchBudget(env, now) {
  const creds = credentials(env);
  if (creds === null) {
    return null;
  }
  try {
    const key = await getJson(creds, '/key/info');
    if (!isRecord(key) || !isRecord(key.info) || typeof key.info.team_id !== 'string' || key.info.team_id === '') {
      return null;
    }
    const info = key.info;
    const team = teamBudget(await getJson(creds, `/team/info?team_id=${encodeURIComponent(info.team_id)}`));
    if (team === null) {
      return null;
    }
    return {
      spend: team.spend,
      max: team.max,
      resetAt: team.resetAt,
      projected: projectedSpend(team, now),
      keyBlocked: info.blocked === true,
    };
  } catch {
    return null;
  }
}

/**
 * Scrive la cache in modo atomico: chi legge non vede mai un file a metà.
 * @param {{ spend: number, max: number, resetAt: number|null, projected: number|null, keyBlocked: boolean }} budget Budget da salvare.
 * @param {number} now Istante della lettura, in millisecondi.
 * @returns {void}
 */
function saveCache(budget, now) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const tmp = `${CACHE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ at: now, ...budget }));
  fs.renameSync(tmp, CACHE_FILE);
}

/**
 * @param {string} file File da controllare.
 * @param {number} maxAge Età massima, in millisecondi.
 * @param {number} now Istante corrente, in millisecondi.
 * @returns {boolean} `true` se il file esiste ed è stato scritto da meno di `maxAge`.
 */
function isFresh(file, maxAge, now) {
  try {
    return now - fs.statSync(file).mtimeMs < maxAge;
  } catch {
    return false;
  }
}

/**
 * Lancia il refresh in background se la cache è scaduta e nessun altro refresh
 * è in corso. Il lock scade da solo: un figlio morto senza ripulirlo non blocca
 * i turni successivi.
 * @param {Record<string, string|undefined>} env Variabili d'ambiente, passate al figlio.
 * @param {number} now Istante corrente, in millisecondi.
 * @returns {void}
 */
function startRefreshIfStale(env, now) {
  if (credentials(env) === null || isFresh(CACHE_FILE, TTL, now) || isFresh(LOCK_FILE, LOCK_TTL, now)) {
    return;
  }
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(LOCK_FILE, String(now));
    spawn(process.execPath, [__filename, '--refresh'], { detached: true, stdio: 'ignore', env }).unref();
  } catch {
    // senza refresh la sessione prosegue, senza budget nella status line
  }
}

/**
 * Corpo del processo in background: legge il budget e riscrive la cache. Se il
 * proxy non risponde la cache resta com'è e invecchia da sola.
 * @returns {Promise<void>}
 */
async function refresh() {
  try {
    const now = Date.now();
    const budget = await fetchBudget(process.env, now);
    if (budget !== null) {
      saveCache(budget, now);
    }
  } finally {
    fs.rmSync(LOCK_FILE, { force: true });
  }
}

if (require.main === module) {
  if (process.argv.includes('--refresh')) {
    refresh();
  } else {
    exitUnlessConfigured();
    startRefreshIfStale(process.env, Date.now());
  }
}

module.exports = { CACHE_FILE, credentials, durationMs, teamBudget, projectedSpend, fetchBudget };
