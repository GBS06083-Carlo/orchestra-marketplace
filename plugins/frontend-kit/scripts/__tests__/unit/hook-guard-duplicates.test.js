const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { tmpDir, writeFile } = require('./fixtures');

const graphLib = require('../../graphify');
const toolchain = require('../../toolchain');

function hook(command) {
  return { type: 'command', command, timeout: 10 };
}

function settingsWith(dir, settings) {
  writeFile(path.join(dir, '.claude', 'settings.json'), typeof settings === 'string' ? settings : JSON.stringify(settings));
  return dir;
}

test('duplicateHookGuards senza settings.json non trova duplicati', () => {
  assert.deepStrictEqual(graphLib.duplicateHookGuards(tmpDir('hg-none')), []);
});

test('duplicateHookGuards con JSON non leggibile non trova duplicati e non lancia', () => {
  assert.deepStrictEqual(graphLib.duplicateHookGuards(settingsWith(tmpDir('hg-broken'), '{ non è JSON')), []);
});

test('duplicateHookGuards conta nudo e percorso assoluto come lo stesso sottocomando', () => {
  const dir = settingsWith(tmpDir('hg-dup'), {
    hooks: {
      PreToolUse: [
        { matcher: 'Bash|Grep', hooks: [hook('graphify hook-guard search')] },
        { matcher: 'Read|Glob', hooks: [hook('graphify hook-guard read')] },
        { matcher: 'Bash|Grep', hooks: [hook('/Users/x/.local/bin/graphify hook-guard search')] },
        { matcher: 'Read|Glob', hooks: [hook('/Users/x/.local/bin/graphify hook-guard read')] },
      ],
      SessionStart: [{ matcher: 'compact', hooks: [hook('graphify hook-guard compact')] }],
    },
  });
  assert.deepStrictEqual(graphLib.duplicateHookGuards(dir), [
    { subcommand: 'search', count: 2 },
    { subcommand: 'read', count: 2 },
  ]);
});

test('duplicateHookGuards riconosce anche la forma graphify.exe', () => {
  const dir = settingsWith(tmpDir('hg-exe'), {
    hooks: { PreToolUse: [{ hooks: [hook('graphify.exe hook-guard read'), hook('C:\\bin\\graphify.exe hook-guard read')] }] },
  });
  assert.deepStrictEqual(graphLib.duplicateHookGuards(dir), [{ subcommand: 'read', count: 2 }]);
});

test('duplicateHookGuards ignora comandi non graphify e voci malformate', () => {
  const dir = settingsWith(tmpDir('hg-noise'), {
    hooks: {
      PreToolUse: [null, { hooks: [null, hook('rtk hook claude'), { type: 'command' }] }],
      Stop: 'non è una lista',
    },
  });
  assert.deepStrictEqual(graphLib.duplicateHookGuards(dir), []);
});

test('duplicateHookGuards con hooks nullo o JSON non oggetto non trova duplicati', () => {
  assert.deepStrictEqual(graphLib.duplicateHookGuards(settingsWith(tmpDir('hg-nullhooks'), { hooks: null })), []);
  assert.deepStrictEqual(graphLib.duplicateHookGuards(settingsWith(tmpDir('hg-null'), 'null')), []);
});

test('hookGuardRows non segnala nulla senza duplicati', () => {
  const dir = settingsWith(tmpDir('hg-clean'), { hooks: { PreToolUse: [{ hooks: [hook('graphify hook-guard search')] }] } });
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.deepStrictEqual(toolchain.hookGuardRows({ subprojects: ['.'] }), []);
});

test('hookGuardRows indica il file da correggere per il progetto radice', () => {
  const dir = settingsWith(tmpDir('hg-root'), {
    hooks: { PreToolUse: [{ hooks: [hook('graphify hook-guard search'), hook('/bin/graphify hook-guard search')] }] },
  });
  process.env.CLAUDE_PROJECT_DIR = dir;
  const rows = toolchain.hookGuardRows({ subprojects: ['.'] });
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].level, 'outdated');
  assert.strictEqual(rows[0].what, 'graphify (hook-guard)');
  assert.strictEqual(rows[0].detail, 'voci duplicate: search ×2');
  assert.match(rows[0].fix, /in \.claude\/settings\.json lascia una sola voce/);
});

test('hookGuardRows indica il file del sottoprogetto con il suo nome', () => {
  const dir = tmpDir('hg-sub');
  settingsWith(path.join(dir, 'front'), {
    hooks: { PreToolUse: [{ hooks: [hook('graphify hook-guard read'), hook('/bin/graphify hook-guard read')] }] },
  });
  process.env.CLAUDE_PROJECT_DIR = dir;
  const rows = toolchain.hookGuardRows({ subprojects: ['front'] });
  assert.strictEqual(rows[0].what, 'graphify (hook-guard front)');
  assert.match(rows[0].fix, /in front\/\.claude\/settings\.json/);
});
