// Robustezza e integrità del pacchetto: gli hook sopravvivono a payload
// malformati, il manifest dichiara i server MCP, gli script copiati nei progetti
// sono sintatticamente validi e non eseguono mai mkcert -install.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const { tmpDir, writeFile } = require('./fixtures');
const { project, run } = require('./suite-helpers');

const SCRIPTS = path.resolve(__dirname, '..', '..');
const PLUGIN = path.resolve(SCRIPTS, '..');
const PRESET_SCRIPTS = path.join(PLUGIN, 'presets', 'scripts');

// --- robustezza degli hook ----------------------------------------------------------------

const HOOKS = [
  'post-graphify-refresh.js', 'pre-bash-guard.js', 'pre-commit-reminder.js', 'pre-file-guard.js',
  'pre-secret-guard.js', 'post-edit-lint.js', 'post-scss-lint.js', 'post-i18n-parity.js', 'stop-test-reminder.js',
];

[
  ['payload vuoto', {}],
  ['senza tool_input', { tool_name: 'Bash' }],
  ['tool_input vuoto', { tool_name: 'Bash', tool_input: {} }],
  ['tool_input null', { tool_name: 'Write', tool_input: null }],
].forEach(([label, payload]) => {
  HOOKS.forEach((hook) => {
    test(`robustezza: ${hook} sopravvive a ${label}`, () => {
      const dir = project();
      const result = run(dir, hook, payload);
      assert.ok(result.code === 0 || result.code === 2, `uscito con code=${result.code}: ${result.stderr.trim().split('\n')[0] || '(nessun errore)'}`);
    });
  });
});

test('robustezza: stdin non JSON viene trattato come payload vuoto', () => {
  const dir = project();
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, 'pre-bash-guard.js')], { input: '{ non json', encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
  assert.strictEqual(r.status, 0);
});

// --- manifest e server MCP -------------------------------------------------------------------

test('manifest: dichiara mcpServers', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.strictEqual(manifest.mcpServers, './.mcp.json');
});

test('mcp: figma e atlassian presenti', () => {
  const mcp = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.mcp.json'), 'utf8'));
  assert.ok(mcp.mcpServers.figma && mcp.mcpServers.atlassian);
});

// --- script copiati nei progetti ------------------------------------------------------------

const syntaxOf = (file) => {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    return null;
  } catch (err) {
    return (err.stderr || '').toString().trim();
  }
};

['generate-ssl-cert.js', 'check-ssl-cert.js'].forEach((name) => {
  test(`ssl: ${name} presente`, () => {
    assert.ok(fs.existsSync(path.join(PRESET_SCRIPTS, 'ssl', name)));
  });
  test(`ssl: ${name} ha sintassi JavaScript valida`, () => {
    assert.strictEqual(syntaxOf(path.join(PRESET_SCRIPTS, 'ssl', name)), null);
  });
});

// `mkcert -install` tocca il trust store di sistema: gli script lo nominano nei
// messaggi, ma non devono mai eseguirlo. Commenti e console.log non contano.
test('ssl: nessuno script esegue mkcert -install', () => {
  const sources = ['generate-ssl-cert.js', 'check-ssl-cert.js']
    .map((name) => fs.readFileSync(path.join(PRESET_SCRIPTS, 'ssl', name), 'utf8'))
    .join('\n');
  const executes = sources.split('\n').some((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || /console\.log/.test(trimmed)) return false;
    return /mkcert\s+-install/.test(trimmed);
  });
  assert.strictEqual(executes, false);
});

test('ssl: check richiama generate per la rigenerazione', () => {
  assert.ok(fs.readFileSync(path.join(PRESET_SCRIPTS, 'ssl', 'check-ssl-cert.js'), 'utf8').includes('generate-ssl-cert.js'));
});

test('npm-lock: sync-npm-lock.js presente', () => {
  assert.ok(fs.existsSync(path.join(PRESET_SCRIPTS, 'npm-lock', 'sync-npm-lock.js')));
});

test('npm-lock: sync-npm-lock.js ha sintassi JavaScript valida', () => {
  assert.strictEqual(syntaxOf(path.join(PRESET_SCRIPTS, 'npm-lock', 'sync-npm-lock.js')), null);
});

const fragmentFile = path.join(PRESET_SCRIPTS, 'changelog', 'package-json-fragment.json');
let fragment = null;
try {
  fragment = JSON.parse(fs.readFileSync(fragmentFile, 'utf8'));
} catch {
  fragment = null;
}

test('changelog: il frammento è JSON valido', () => {
  assert.notStrictEqual(fragment, null);
});

test('changelog: il frammento dichiara gli script e la config', () => {
  assert.ok(fragment && fragment.scripts && fragment.scripts.changelog && fragment['auto-changelog']);
});

test('changelog: il template dichiarato nel frammento esiste', () => {
  assert.ok(fragment && fs.existsSync(path.join(PRESET_SCRIPTS, 'changelog', fragment['auto-changelog'].template)));
});

// --- avvio di sessione senza rete ----------------------------------------------------------------

test('session-start: con il lock di un refresh recente risponde subito, senza attendere la rete', () => {
  const dir = project();
  const home = tmpDir('session-timing');
  writeFile(path.join(home, '.cache', 'frontend-kit', 'toolchain.lock'), String(Date.now()));
  const started = Date.now();
  const out = execFileSync('node', [path.join(SCRIPTS, 'session-start.js')], {
    input: JSON.stringify({ cwd: dir }),
    encoding: 'utf8',
    env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: dir },
  });
  assert.ok(Date.now() - started < 3000, 'l\'avvio non deve attendere la rete');
  assert.strictEqual(JSON.parse(out).hookSpecificOutput.hookEventName, 'SessionStart');
});

void tmpDir;
