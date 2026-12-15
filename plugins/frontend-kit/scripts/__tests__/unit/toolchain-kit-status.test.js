const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDir, writeFile, installFakeBin } = require('./fixtures');
const { gitRepo } = require('./hooks-helpers');

process.env.HOME = tmpDir('tcks-home');
const project = tmpDir('tcks');
process.env.CLAUDE_PROJECT_DIR = project;
// Formato reale di `claude plugin list`: un blocco per plugin, con la riga Status.
const entry = (name, market, status = '✔ enabled', error = null) => {
  const lines = [`  ❯ ${name}@${market}`, '    Version: 1.0.0', '    Scope: user', `    Status: ${status}`];
  if (error) {
    lines.push(`    Error: ${error}`);
  }
  return `${lines.join('\n')}\n\n`;
};
const OFFICIAL = ['superpowers', 'claude-code-setup', 'playwright'].map((name) => entry(name, 'claude-plugins-official')).join('');
const KIT_STATUS = entry('kit-status', 'orchestra-marketplace');
const bin = installFakeBin({
  curl: '{"info":{"version":"9.9.10"}}',
  brew: '{"formulae":[{"versions":{"stable":"2.0.0"}}]}',
  claude: OFFICIAL,
  rtk: 'rtk 1.0.0\n',
  graphify: 'graphify 9.9.9\n',
});
const tc = require('../../toolchain');

function setPlugins(list) {
  const body = `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(list)});\n`;
  fs.writeFileSync(path.join(bin, 'claude'), body);
}

const row = (rows) => rows.find((r) => r.what === 'kit-status');

test('diagnose: kit-status mancante è solo suggerito e propone l\'install, il marketplace è quello del kit', () => {
  setPlugins(OFFICIAL);
  const found = row(tc.diagnose(false));
  assert.strictEqual(found.level, 'suggested');
  assert.strictEqual(found.fix, 'claude plugin install kit-status@orchestra-marketplace');
});

test('actionable esclude i suggeriti, suggestions li elenca', () => {
  setPlugins(OFFICIAL);
  const rows = tc.diagnose(false);
  assert.ok(!tc.actionable(rows).some((r) => r.what === 'kit-status'));
  assert.deepStrictEqual(tc.suggestions(rows).map((r) => r.what), ['kit-status']);
});

test('diagnose: kit-status installato è a posto', () => {
  setPlugins(`${OFFICIAL}${KIT_STATUS}`);
  const found = row(tc.diagnose(false));
  assert.strictEqual(found.level, 'ok');
  assert.strictEqual(found.fix, null);
});

test('diagnose: un plugin ufficiale mancante propone ancora marketplace add e install', () => {
  setPlugins(KIT_STATUS);
  const found = tc.diagnose(false).find((r) => r.what === 'playwright');
  assert.strictEqual(found.fix, 'claude plugin marketplace add claude-plugins-official && claude plugin install playwright@claude-plugins-official');
});

test('testStateIgnoreRows: un repository che non ignora il file di stato va sistemato', () => {
  const { dir } = gitRepo('tcks-repo');
  process.env.CLAUDE_PROJECT_DIR = dir;
  const rows = tc.testStateIgnoreRows();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].level, 'missing');
  assert.strictEqual(rows[0].scope, 'project');
  assert.ok(rows[0].fix.includes('.claude/frontend-kit-last-test.json') && rows[0].fix.includes('.claude/frontend-kit-last-test.lcov'));
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('testStateIgnoreRows: il fix proposto risolve il problema', () => {
  const { dir } = gitRepo('tcks-fix');
  process.env.CLAUDE_PROJECT_DIR = dir;
  const [problem] = tc.testStateIgnoreRows();
  require('node:child_process').execSync(problem.fix, { cwd: dir });
  assert.deepStrictEqual(tc.testStateIgnoreRows(), []);
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('testStateIgnoreRows: niente se i due file sono già ignorati', () => {
  const { dir } = gitRepo('tcks-ok');
  writeFile(path.join(dir, '.gitignore'), '.claude/frontend-kit-last-test.json\n.claude/frontend-kit-last-test.lcov\n');
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.deepStrictEqual(tc.testStateIgnoreRows(), []);
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('testStateIgnoreRows: un solo file ignorato segnala comunque il problema', () => {
  const { dir } = gitRepo('tcks-half');
  writeFile(path.join(dir, '.gitignore'), '.claude/frontend-kit-last-test.json\n');
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.strictEqual(tc.testStateIgnoreRows().length, 1);
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('testStateIgnoreRows: niente fuori da un repository git', () => {
  assert.deepStrictEqual(tc.testStateIgnoreRows(), []);
});

test('diagnose include la riga del .gitignore di un progetto che non ignora il file di stato', () => {
  setPlugins(`${OFFICIAL}${KIT_STATUS}`);
  const { dir } = gitRepo('tcks-diag');
  process.env.CLAUDE_PROJECT_DIR = dir;
  assert.ok(tc.diagnose(false).some((r) => r.what === 'frontend-kit (.gitignore, file di stato)'));
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('verdict: con un suggerito dice nulla da fare e lo elenca a parte, con il segno ○', () => {
  const text = tc.verdict([{ level: 'ok', what: 'x', detail: 'ok', fix: null }, { level: 'suggested', what: 'kit-status', detail: 'd', fix: 'claude plugin install kit-status@orchestra-marketplace' }]);
  assert.match(text, /Nulla da fare\./);
  assert.match(text, /1 suggeriti, facoltativi \(○\): kit-status\. Non bloccano il kit\./);
});

test('verdict: un obbligatorio mancante conta e il suggerito non entra nel conteggio', () => {
  const text = tc.verdict([{ level: 'missing', what: 'a', detail: 'd', fix: 'fix a' }, { level: 'suggested', what: 'kit-status', detail: 'd', fix: 'fix b' }]);
  assert.match(text, /^\n1 da sistemare\./);
  assert.match(text, /1 suggeriti/);
});

test('verdict: senza suggeriti non nomina i facoltativi', () => {
  assert.doesNotMatch(tc.verdict([{ level: 'ok', what: 'x', detail: 'ok', fix: null }]), /suggeriti/);
});

test('diagnose: un plugin installato ma disattivato non è a posto e propone di attivarlo', () => {
  setPlugins(`${entry('superpowers', 'claude-plugins-official', '✘ disabled')}${KIT_STATUS}`);
  const found = tc.diagnose(false).find((r) => r.what === 'superpowers');
  assert.strictEqual(found.level, 'missing');
  assert.match(found.detail, /disattivato/);
  assert.strictEqual(found.fix, 'claude plugin enable superpowers@claude-plugins-official');
});

test('diagnose: un plugin che non si carica riporta l\'errore, non è "installato"', () => {
  const error = 'Hook load failed: [{ "expected": "record" }]';
  setPlugins(`${OFFICIAL}${entry('kit-status', 'orchestra-marketplace', '✘ failed to load', error)}`);
  const found = row(tc.diagnose(false));
  assert.strictEqual(found.level, 'suggested');
  assert.match(found.detail, /non si carica/);
  assert.ok(found.detail.includes(error));
  assert.match(found.detail, /supporta i mod/);
  assert.strictEqual(found.fix, 'claude plugin update kit-status@orchestra-marketplace');
});

test('diagnose: di un errore su più righe si tiene la prima', () => {
  const block = `${entry('kit-status', 'orchestra-marketplace', '✘ failed to load', 'prima riga')}`.replace('prima riga', 'prima riga\n           seconda riga');
  setPlugins(`${OFFICIAL}${block}`);
  const found = row(tc.diagnose(false));
  assert.ok(found.detail.includes('prima riga') && !found.detail.includes('seconda riga'));
});

test('diagnose: un obbligatorio che non si carica resta missing e conta tra le righe da sistemare', () => {
  setPlugins(`${entry('superpowers', 'claude-plugins-official', '✘ failed to load', 'boom')}${KIT_STATUS}`);
  const rows = tc.diagnose(false);
  const found = rows.find((r) => r.what === 'superpowers');
  assert.strictEqual(found.level, 'missing');
  assert.ok(tc.actionable(rows).includes(found));
});

test('diagnose: un elenco senza riga Status vale come attivo (CLI più vecchia)', () => {
  setPlugins(`${OFFICIAL.replace(/    Status: .*\n/g, '')}${KIT_STATUS}`);
  assert.strictEqual(tc.diagnose(false).find((r) => r.what === 'superpowers').level, 'ok');
});

const { configure } = require('./hooks-helpers');

function coverageProject(prefix, runner, file, text) {
  const dir = tmpDir(prefix);
  configure(dir, { test: { runner, command: 'pnpm test', threshold: 95 } });
  if (file) {
    writeFile(path.join(dir, file), text);
  }
  process.env.CLAUDE_PROJECT_DIR = dir;
}

test('coverageReporterRows: Vitest senza lcov propone di aggiungerlo, come suggerimento', () => {
  coverageProject('tcks-cov-v', 'vitest', 'vitest.config.ts', "export default { test: { coverage: { reporter: ['html', 'text'] } } };\n");
  const rows = tc.coverageReporterRows();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].level, 'suggested');
  assert.strictEqual(rows[0].scope, 'project');
  assert.ok(rows[0].fix.includes('coverage.reporter') && rows[0].fix.includes('vitest.config.ts'));
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('coverageReporterRows: Jest senza lcov cita coverageReporters', () => {
  coverageProject('tcks-cov-j', 'jest', 'jest.config.js', 'module.exports = {};\n');
  assert.ok(tc.coverageReporterRows()[0].fix.includes('coverageReporters'));
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('coverageReporterRows: niente se lcov è già nella config', () => {
  coverageProject('tcks-cov-ok', 'vitest', 'vitest.config.ts', "export default { test: { coverage: { reporter: ['text', 'lcov'] } } };\n");
  assert.deepStrictEqual(tc.coverageReporterRows(), []);
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('coverageReporterRows: niente senza file di config o con un runner diverso', () => {
  coverageProject('tcks-cov-nofile', 'vitest');
  assert.deepStrictEqual(tc.coverageReporterRows(), []);
  coverageProject('tcks-cov-node', 'node', 'vitest.config.ts', 'x');
  assert.deepStrictEqual(tc.coverageReporterRows(), []);
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('coverageReporterRows: il suggerimento non entra tra le righe da sistemare', () => {
  setPlugins(`${OFFICIAL}${KIT_STATUS}`);
  coverageProject('tcks-cov-diag', 'jest', 'jest.config.js', 'module.exports = {};\n');
  const rows = tc.diagnose(false);
  assert.ok(tc.suggestions(rows).some(r => r.what === 'frontend-kit (coverage lcov)'));
  assert.ok(!tc.actionable(rows).some(r => r.what === 'frontend-kit (coverage lcov)'));
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('coverageReporterRows: lcov citato in un commento o fuori dai reporter non conta', () => {
  const cases = [
    "// aggiungere lcov\nexport default { test: { coverage: { reporter: ['text'] } } };\n",
    "/* reporter: ['lcov'] */\nexport default { test: { coverage: { reporter: ['text'] } } };\n",
    "export default { test: { coverage: { reporter: ['text'], reportsDirectory: 'lcov' } } };\n",
    "export default { test: { reporters: ['lcov'] } };\n",
  ];
  cases.forEach((text, i) => {
    coverageProject(`tcks-cov-fake${i}`, 'vitest', 'vitest.config.ts', text);
    assert.strictEqual(tc.coverageReporterRows().length, 1, text);
  });
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('coverageReporterRows: riconosce lcov come stringa, in coppie e dopo altri reporter', () => {
  const cases = [
    ['vitest', "coverage: { reporter: 'lcov' }"],
    ['vitest', "coverage: { reporter: [['json', { file: 'x' }], 'lcov'] }"],
    ['vitest', "coverage: { reporter: [\"text\", [\"lcovonly\", {}]] }"],
    ['jest', "module.exports = { coverageReporters: ['text', 'lcov'] };"],
    ['jest', "module.exports = { // http://x\n coverageReporters: ['lcov'] };"],
  ];
  cases.forEach(([runner, text], i) => {
    const file = runner === 'jest' ? 'jest.config.js' : 'vitest.config.ts';
    coverageProject(`tcks-cov-real${i}`, runner, file, text);
    assert.deepStrictEqual(tc.coverageReporterRows(), [], text);
  });
  process.env.CLAUDE_PROJECT_DIR = project;
});

const ANGULAR_NO_LCOV = '{ "test": { "options": { "coverageReporters": [ "text-summary", "html" ] } } }\n';
const ANGULAR_LCOV = '{ "test": { "options": { "coverageReporters": [ "html", "lcov" ] } } }\n';

test('coverageReporterRows: con angular.json contano i suoi coverageReporters, non la config del runner', () => {
  coverageProject('tcks-cov-ng', 'vitest', 'angular.json', ANGULAR_NO_LCOV);
  writeFile(path.join(process.env.CLAUDE_PROJECT_DIR, 'vitest.config.ts'), "export default { test: { coverage: { reporter: ['lcov'] } } };\n");
  const rows = tc.coverageReporterRows();
  assert.strictEqual(rows.length, 1);
  assert.ok(rows[0].fix.includes('coverageReporters') && rows[0].fix.includes('angular.json'));
  coverageProject('tcks-cov-ng-ok', 'vitest', 'angular.json', ANGULAR_LCOV);
  assert.deepStrictEqual(tc.coverageReporterRows(), []);
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('coverageReporterRows: un angular.json senza coverageReporters lascia decidere la config del runner', () => {
  coverageProject('tcks-cov-ng-plain', 'vitest', 'angular.json', '{ "projects": {} }\n');
  assert.deepStrictEqual(tc.coverageReporterRows(), []);
  writeFile(path.join(process.env.CLAUDE_PROJECT_DIR, 'vitest.config.ts'), "export default { test: { coverage: { reporter: ['text'] } } };\n");
  assert.ok(tc.coverageReporterRows()[0].fix.includes('vitest.config.ts'));
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('coverageReporterRows: da un workspace controlla ogni sottoprogetto e nomina quelli senza lcov', () => {
  const dir = tmpDir('tcks-cov-ws');
  configure(dir, { subprojects: ['alfa', 'beta', 'gamma'], test: { runner: 'vitest', command: 'pnpm test', threshold: 95 } });
  writeFile(path.join(dir, 'alfa', 'angular.json'), ANGULAR_NO_LCOV);
  writeFile(path.join(dir, 'beta', 'angular.json'), ANGULAR_LCOV);
  writeFile(path.join(dir, 'gamma', 'vitest.config.ts'), "export default { test: { coverage: { reporter: ['text'] } } };\n");
  process.env.CLAUDE_PROJECT_DIR = dir;
  const rows = tc.coverageReporterRows();
  assert.deepStrictEqual(rows.map((r) => r.what), ['frontend-kit (coverage lcov alfa)', 'frontend-kit (coverage lcov gamma)']);
  assert.ok(rows[0].fix.startsWith('in alfa: ') && rows[0].fix.includes('angular.json'));
  assert.ok(rows[1].fix.includes('vitest.config.ts'));
  process.env.CLAUDE_PROJECT_DIR = project;
});

test('coverageReporterRows: un sottoprogetto con la propria config usa il proprio runner', () => {
  const dir = tmpDir('tcks-cov-ws-own');
  configure(dir, { subprojects: ['svc'], test: { runner: 'vitest', command: 'pnpm test', threshold: 95 } });
  configure(path.join(dir, 'svc'), { test: { runner: 'jest', command: 'pnpm test', threshold: 95 } });
  writeFile(path.join(dir, 'svc', 'jest.config.js'), 'module.exports = {};\n');
  process.env.CLAUDE_PROJECT_DIR = dir;
  const rows = tc.coverageReporterRows();
  assert.strictEqual(rows.length, 1);
  assert.ok(rows[0].fix.includes('coverageReporters') && rows[0].fix.includes('jest.config.js'));
  process.env.CLAUDE_PROJECT_DIR = project;
});
