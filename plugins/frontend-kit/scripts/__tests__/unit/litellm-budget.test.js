const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { tmpDir, writeFile } = require('./fixtures');
const { project } = require('./suite-helpers');
const { credentials, durationMs, teamBudget, projectedSpend, fetchBudget } = require('../../litellm-budget');

const SCRIPT = path.resolve(__dirname, '..', '..', 'litellm-budget.js');
const DAY = 24 * 60 * 60 * 1000;
const TOKEN = 'sk-segreto-di-prova';
const EMAIL = 'qualcuno@example.com';
const NOW = Date.parse('2026-12-17T00:00:00Z');

function teamInfo(overrides = {}) {
  return {
    team_info: {
      team_id: 'team-a',
      spend: 352.5934453849995,
      max_budget: 2000,
      budget_duration: '7d',
      budget_reset_at: '2026-12-21T00:00:00Z',
      members_with_roles: [{ user_id: 'u1', user_email: EMAIL, role: 'user' }],
      ...overrides,
    },
  };
}

function keyInfo(overrides = {}) {
  return { info: { team_id: 'team-a', blocked: null, ...overrides } };
}

// Proxy finto: l'unica dipendenza esterna dello script. `routes` associa un percorso a { status, body }.
async function proxy(routes) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    requests.push({ path: url.pathname, query: url.search, auth: req.headers.authorization });
    const route = routes[url.pathname] ?? { status: 404, body: {} };
    res.writeHead(route.status ?? 200, { 'content-type': 'application/json' });
    if (typeof route.body === 'string') {
      res.end(route.body);
      return;
    }
    res.end(JSON.stringify(route.body));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    close: () => {
      server.closeAllConnections();
      return new Promise(resolve => server.close(resolve));
    },
  };
}

function healthyRoutes(team = teamInfo(), key = keyInfo()) {
  return { '/key/info': { body: key }, '/team/info': { body: team } };
}

function envFor(url) {
  return { ANTHROPIC_BASE_URL: url, ANTHROPIC_AUTH_TOKEN: TOKEN };
}

function runScript(args, { dir, home, env }) {
  return new Promise(resolve => {
    const options = { env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: dir, ...env } };
    execFile(process.execPath, [SCRIPT, ...args], options, (error, stdout, stderr) => {
      resolve({ code: error?.code ?? 0, stdout, stderr });
    });
  });
}

async function waitFor(condition, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (condition()) {
      return true;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  return false;
}

function cachePaths(home) {
  const dir = path.join(home, '.cache', 'frontend-kit');
  return { dir, cache: path.join(dir, 'litellm.json'), lock: path.join(dir, 'litellm.lock') };
}

// --- credentials ---------------------------------------------------------------------------

test('credentials: senza ANTHROPIC_BASE_URL o senza chiave non c\'è nulla da chiedere', () => {
  assert.strictEqual(credentials({ ANTHROPIC_AUTH_TOKEN: TOKEN }), null);
  assert.strictEqual(credentials({ ANTHROPIC_BASE_URL: 'http://proxy:4000' }), null);
  assert.strictEqual(credentials({}), null);
});

test('credentials: ANTHROPIC_AUTH_TOKEN ha la precedenza su ANTHROPIC_API_KEY, che fa da ripiego', () => {
  const base = 'http://proxy:4000';
  assert.strictEqual(credentials({ ANTHROPIC_BASE_URL: base, ANTHROPIC_AUTH_TOKEN: 'a', ANTHROPIC_API_KEY: 'b' }).token, 'a');
  assert.strictEqual(credentials({ ANTHROPIC_BASE_URL: base, ANTHROPIC_API_KEY: 'b' }).token, 'b');
});

test('credentials: accetta solo http e https, e toglie le barre finali', () => {
  assert.deepStrictEqual(credentials({ ANTHROPIC_BASE_URL: 'https://proxy.example/litellm//', ANTHROPIC_AUTH_TOKEN: TOKEN }), { base: 'https://proxy.example/litellm', token: TOKEN });
  assert.strictEqual(credentials({ ANTHROPIC_BASE_URL: 'ftp://proxy', ANTHROPIC_AUTH_TOKEN: TOKEN }), null);
  assert.strictEqual(credentials({ ANTHROPIC_BASE_URL: 'non un indirizzo', ANTHROPIC_AUTH_TOKEN: TOKEN }), null);
});

// --- durationMs ----------------------------------------------------------------------------

test('durationMs: legge secondi, minuti, ore e giorni; il resto non si interpreta', () => {
  assert.strictEqual(durationMs('30s'), 30 * 1000);
  assert.strictEqual(durationMs('15m'), 15 * 60 * 1000);
  assert.strictEqual(durationMs('12h'), 12 * 60 * 60 * 1000);
  assert.strictEqual(durationMs('7d'), 7 * DAY);
  assert.strictEqual(durationMs('1mo'), null, 'il mese dipende dal calendario');
  assert.strictEqual(durationMs(''), null);
  assert.strictEqual(durationMs(undefined), null);
  assert.strictEqual(durationMs(7), null);
});

// --- teamBudget ----------------------------------------------------------------------------

test('teamBudget: estrae spesa, tetto, reset e durata della finestra', () => {
  assert.deepStrictEqual(teamBudget(teamInfo()), {
    spend: 352.5934453849995,
    max: 2000,
    resetAt: Date.parse('2026-12-21T00:00:00Z'),
    windowMs: 7 * DAY,
  });
});

test('teamBudget: un team senza budget o con forma sbagliata non ha niente da mostrare', () => {
  assert.strictEqual(teamBudget(teamInfo({ max_budget: null })), null);
  assert.strictEqual(teamBudget(teamInfo({ max_budget: 0 })), null);
  assert.strictEqual(teamBudget(teamInfo({ max_budget: '2000' })), null);
  assert.strictEqual(teamBudget(teamInfo({ spend: null })), null);
  assert.strictEqual(teamBudget({ team_info: [] }), null);
  assert.strictEqual(teamBudget({}), null);
  assert.strictEqual(teamBudget(null), null);
  assert.strictEqual(teamBudget('testo'), null);
});

test('teamBudget: reset o durata illeggibili si scartano senza invalidare il resto', () => {
  const budget = teamBudget(teamInfo({ budget_reset_at: 'ieri', budget_duration: '1mo' }));
  assert.strictEqual(budget.resetAt, null);
  assert.strictEqual(budget.windowMs, null);
  assert.strictEqual(budget.max, 2000);
});

// --- projectedSpend ------------------------------------------------------------------------

test('projectedSpend: estrapola linearmente a fine finestra', () => {
  const budget = { spend: 300, resetAt: NOW + 4 * DAY, windowMs: 7 * DAY };
  assert.strictEqual(projectedSpend(budget, NOW), 700, '300 in 3 giorni su 7');
});

test('projectedSpend: senza finestra nota, o con meno di un giorno trascorso, non stima', () => {
  assert.strictEqual(projectedSpend({ spend: 300, resetAt: null, windowMs: 7 * DAY }, NOW), null);
  assert.strictEqual(projectedSpend({ spend: 300, resetAt: NOW + 4 * DAY, windowMs: null }, NOW), null);
  assert.strictEqual(projectedSpend({ spend: 300, resetAt: NOW + 6.5 * DAY, windowMs: 7 * DAY }, NOW), null);
});

test('projectedSpend: con la finestra già finita il contatore non è stato azzerato e la stima non vale', () => {
  assert.strictEqual(projectedSpend({ spend: 300, resetAt: NOW - DAY, windowMs: 7 * DAY }, NOW), null);
});

// --- fetchBudget ---------------------------------------------------------------------------

test('fetchBudget: ricava il team da /key/info, ne legge il budget e manda la chiave come Bearer', async () => {
  const server = await proxy(healthyRoutes());
  try {
    const budget = await fetchBudget(envFor(server.url), NOW);
    assert.deepStrictEqual(budget, {
      spend: 352.5934453849995,
      max: 2000,
      resetAt: Date.parse('2026-12-21T00:00:00Z'),
      projected: 823,
      keyBlocked: false,
    });
    assert.deepStrictEqual(server.requests.map(r => r.path), ['/key/info', '/team/info']);
    assert.strictEqual(server.requests[1].query, '?team_id=team-a');
    assert.ok(server.requests.every(r => r.auth === `Bearer ${TOKEN}`));
  } finally {
    await server.close();
  }
});

test('fetchBudget: segnala la chiave bloccata', async () => {
  const server = await proxy(healthyRoutes(teamInfo(), keyInfo({ blocked: true })));
  try {
    assert.strictEqual((await fetchBudget(envFor(server.url), NOW)).keyBlocked, true);
  } finally {
    await server.close();
  }
});

test('fetchBudget: il team_id nell\'URL è codificato', async () => {
  const server = await proxy(healthyRoutes(teamInfo(), keyInfo({ team_id: 'a b&c' })));
  try {
    await fetchBudget(envFor(server.url), NOW);
    assert.strictEqual(server.requests[1].query, '?team_id=a%20b%26c');
  } finally {
    await server.close();
  }
});

test('fetchBudget: senza configurazione non apre nessuna connessione', async () => {
  assert.strictEqual(await fetchBudget({}, NOW), null);
});

[
  ['/key/info risponde 401', { '/key/info': { status: 401, body: {} } }],
  ['/key/info non è JSON', { '/key/info': { body: 'non json' } }],
  ['/key/info non ha info', { '/key/info': { body: {} } }],
  ['la chiave non ha un team', healthyRoutes(teamInfo(), keyInfo({ team_id: null }))],
  ['il team_id è vuoto', healthyRoutes(teamInfo(), keyInfo({ team_id: '' }))],
  ['/team/info risponde 403', { '/key/info': { body: keyInfo() }, '/team/info': { status: 403, body: {} } }],
  ['/team/info non è JSON', { '/key/info': { body: keyInfo() }, '/team/info': { body: 'non json' } }],
  ['il team non ha un budget', healthyRoutes(teamInfo({ max_budget: null }))],
].forEach(([label, routes]) => {
  test(`fetchBudget: ${label}, nessun budget`, async () => {
    const server = await proxy(routes);
    try {
      assert.strictEqual(await fetchBudget(envFor(server.url), NOW), null);
    } finally {
      await server.close();
    }
  });
});

test('fetchBudget: con il proxy irraggiungibile non lancia', async () => {
  const server = await proxy({});
  const { url } = server;
  await server.close();
  assert.strictEqual(await fetchBudget(envFor(url), NOW), null);
});

// --- processo in background (--refresh) ----------------------------------------------------

test('--refresh: scrive in cache solo numeri, mai la chiave né le email, e toglie il lock', async () => {
  const server = await proxy(healthyRoutes());
  const home = tmpDir('lb-home');
  const { dir, cache, lock } = cachePaths(home);
  writeFile(lock, '0');
  try {
    const result = await runScript(['--refresh'], { dir: project(), home, env: envFor(server.url) });
    assert.strictEqual(result.code, 0, result.stderr);
    const text = fs.readFileSync(cache, 'utf8');
    const saved = JSON.parse(text);
    assert.strictEqual(typeof saved.at, 'number');
    assert.strictEqual(saved.spend, 352.5934453849995);
    assert.strictEqual(saved.max, 2000);
    assert.strictEqual(saved.keyBlocked, false);
    assert.ok(!text.includes(TOKEN), 'la chiave non va su disco');
    assert.ok(!text.includes(EMAIL), 'le email non vanno su disco');
    assert.ok(!fs.existsSync(lock), 'il lock va tolto a fine refresh');
    assert.deepStrictEqual(fs.readdirSync(dir).filter(name => name.endsWith('.tmp')), [], 'nessun file temporaneo');
  } finally {
    await server.close();
  }
});

test('--refresh: se il proxy non risponde la cache precedente resta com\'è e il lock si toglie', async () => {
  const server = await proxy({ '/key/info': { status: 500, body: {} } });
  const home = tmpDir('lb-home');
  const { cache, lock } = cachePaths(home);
  writeFile(cache, '{"at":1,"spend":1,"max":2,"resetAt":null,"projected":null,"keyBlocked":false}');
  writeFile(lock, '0');
  try {
    await runScript(['--refresh'], { dir: project(), home, env: envFor(server.url) });
    assert.strictEqual(fs.readFileSync(cache, 'utf8'), '{"at":1,"spend":1,"max":2,"resetAt":null,"projected":null,"keyBlocked":false}');
    assert.ok(!fs.existsSync(lock));
  } finally {
    await server.close();
  }
});

// --- hook (Stop e SessionStart) ------------------------------------------------------------

test('hook: con la cache assente lancia il refresh in background e la cache compare', async () => {
  const server = await proxy(healthyRoutes());
  const home = tmpDir('lb-home');
  const { cache } = cachePaths(home);
  try {
    const result = await runScript([], { dir: project(), home, env: envFor(server.url) });
    assert.strictEqual(result.code, 0, result.stderr);
    assert.strictEqual(result.stdout, '', 'un hook di sola cache non parla alla sessione');
    assert.ok(await waitFor(() => fs.existsSync(cache)), 'il processo in background non ha scritto la cache');
    assert.strictEqual(JSON.parse(fs.readFileSync(cache, 'utf8')).max, 2000);
  } finally {
    await server.close();
  }
});

test('hook: senza ANTHROPIC_BASE_URL non lancia nulla e non crea né cache né lock', async () => {
  const home = tmpDir('lb-home');
  const result = await runScript([], { dir: project(), home, env: { ANTHROPIC_BASE_URL: '', ANTHROPIC_AUTH_TOKEN: TOKEN } });
  assert.strictEqual(result.code, 0, result.stderr);
  assert.ok(!fs.existsSync(cachePaths(home).dir));
});

test('hook: con la cache ancora fresca non rilancia il refresh', async () => {
  const server = await proxy(healthyRoutes());
  const home = tmpDir('lb-home');
  const { cache, lock } = cachePaths(home);
  writeFile(cache, '{"at":1,"spend":1,"max":2,"resetAt":null,"projected":null,"keyBlocked":false}');
  try {
    await runScript([], { dir: project(), home, env: envFor(server.url) });
    assert.ok(!fs.existsSync(lock));
    assert.deepStrictEqual(server.requests, []);
  } finally {
    await server.close();
  }
});

test('hook: con un lock recente un altro refresh è già in corso e non se ne lancia un secondo', async () => {
  const server = await proxy(healthyRoutes());
  const home = tmpDir('lb-home');
  const { cache, lock } = cachePaths(home);
  writeFile(lock, String(Date.now()));
  try {
    await runScript([], { dir: project(), home, env: envFor(server.url) });
    assert.ok(!fs.existsSync(cache));
    assert.deepStrictEqual(server.requests, []);
  } finally {
    await server.close();
  }
});

test('hook: un lock scaduto non blocca: il refresh riparte', async () => {
  const server = await proxy(healthyRoutes());
  const home = tmpDir('lb-home');
  const { cache, lock } = cachePaths(home);
  writeFile(lock, '0');
  const old = new Date(Date.now() - 60 * 60 * 1000);
  fs.utimesSync(lock, old, old);
  try {
    await runScript([], { dir: project(), home, env: envFor(server.url) });
    assert.ok(await waitFor(() => fs.existsSync(cache)));
  } finally {
    await server.close();
  }
});

test('hook: in un progetto senza configurazione del kit non fa nulla', async () => {
  const server = await proxy(healthyRoutes());
  const home = tmpDir('lb-home');
  try {
    const result = await runScript([], { dir: tmpDir('lb-noconfig'), home, env: envFor(server.url) });
    assert.strictEqual(result.code, 0, result.stderr);
    assert.ok(!fs.existsSync(cachePaths(home).dir));
    assert.deepStrictEqual(server.requests, []);
  } finally {
    await server.close();
  }
});

test('hook: se la cache non si può creare esce senza errori e la sessione prosegue', async () => {
  const server = await proxy(healthyRoutes());
  const home = writeFile(path.join(tmpDir('lb-home'), 'un-file'), 'non una cartella');
  try {
    const result = await runScript([], { dir: project(), home, env: envFor(server.url) });
    assert.strictEqual(result.code, 0, result.stderr);
    assert.deepStrictEqual(server.requests, []);
  } finally {
    await server.close();
  }
});
