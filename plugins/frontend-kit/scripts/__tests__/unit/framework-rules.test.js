// Regole di riga per framework (post-edit-lint): mappa per nome, gating di
// versione, e copertura di TypeScript e JavaScript.
const test = require('node:test');
const assert = require('node:assert');
const { project, writeTo, assertWarns, assertAllows } = require('./suite-helpers');

const EDIT = 'post-edit-lint.js';
const react = version => ({ framework: { name: 'react', version }, test: { runner: 'vitest', command: 'pnpm test' } });
const angular = { framework: { name: 'angular', version: 20 } };

test('framework-rules: un nome di framework sconosciuto o ostile non attiva regole né lancia', () => {
  ['vue', 'none', 'constructor', '__proto__', 'toString'].forEach(name => {
    const dir = project({ framework: { name, version: 20 } });
    assertAllows(dir, EDIT, writeTo(dir, 'src/a.ts', 'constructor(private svc: Service) {}\n'));
  });
});

test('framework-rules: Angular conserva la regola sul costruttore', () => {
  const dir = project(angular);
  assertWarns(dir, EDIT, writeTo(dir, 'src/a.ts', 'constructor(private svc: Service) {}\n'), 'inject()');
});

test('framework-rules: applicableRules ritorna [] senza framework dichiarato', () => {
  assert.deepStrictEqual(require('../../framework-rules').applicableRules({}), []);
});

test('framework-rules: React segnala le API di react-dom rimosse in 19', () => {
  const dir = project(react(19));
  [
    'ReactDOM.render(<App />, el);',
    'ReactDOM.hydrate(<App />, el);',
    'ReactDOM.unmountComponentAtNode(el);',
    'const n = ReactDOM.findDOMNode(this);',
    'unmountComponentAtNode(el);',
  ].forEach((line, i) => {
    assertWarns(dir, EDIT, writeTo(dir, `src/r${i}.tsx`, `${line}\n`), 'createRoot');
  });
});

test('framework-rules: React segnala propTypes', () => {
  const dir = project(react(19));
  assertWarns(dir, EDIT, writeTo(dir, 'src/p.tsx', 'Button.propTypes = { a: 1 };\n'), 'TypeScript');
  assertWarns(dir, EDIT, writeTo(dir, 'src/p2.tsx', '  static propTypes = {};\n'), 'propTypes');
});

test('framework-rules: React segnala il Legacy Context e createFactory', () => {
  const dir = project(react(19));
  ['Foo.contextTypes = {};', 'static childContextTypes = {};', 'getChildContext() {}', 'const f = React.createFactory("a");']
    .forEach((line, i) => assertWarns(dir, EDIT, writeTo(dir, `src/c${i}.tsx`, `${line}\n`), 'createContext'));
});

test('framework-rules: React segnala i ref di tipo stringa', () => {
  const dir = project(react(19));
  assertWarns(dir, EDIT, writeTo(dir, 'src/s.tsx', 'const a = <input ref="name" />;\n'), 'ref callback');
  assertWarns(dir, EDIT, writeTo(dir, 'src/s2.tsx', "const a = <input ref='name' />;\n"), 'ref callback');
  assertWarns(dir, EDIT, writeTo(dir, 'src/s3.tsx', 'this.refs.name.focus();\n'), 'ref callback');
});

test('framework-rules: React segnala i moduli di test rimossi', () => {
  const dir = project(react(19));
  assertWarns(dir, EDIT, writeTo(dir, 'src/t.tsx', "import { render } from 'react-dom/test-utils';\n"), 'act');
  assertWarns(dir, EDIT, writeTo(dir, 'src/t2.tsx', "import shallow from 'react-test-renderer/shallow';\n"), 'act');
  assertWarns(dir, EDIT, writeTo(dir, 'src/t3.tsx', "const t = require('react-dom/test-utils');\n"), 'act');
  assertWarns(dir, EDIT, writeTo(dir, 'src/t4.tsx', "import {\n  render,\n} from 'react-dom/test-utils';\n"), 'act');
});

test('framework-rules: React 18 non segnala le API rimosse in 19', () => {
  const dir = project(react(18));
  assertAllows(dir, EDIT, writeTo(dir, 'src/a.tsx', 'ReactDOM.render(<App />, el);\n'));
});

test('framework-rules: React senza versione dichiarata segnala le API rimosse', () => {
  const dir = project(react(null));
  assertWarns(dir, EDIT, writeTo(dir, 'src/a.tsx', 'ReactDOM.render(<App />, el);\n'), 'createRoot');
});

test('framework-rules: un commento che cita l\'API rimossa non segnala', () => {
  const dir = project(react(19));
  assertAllows(dir, EDIT, writeTo(dir, 'src/a.tsx', "// import x from 'react-dom/test-utils';\n// ReactDOM.render(\n"));
  assertAllows(dir, EDIT, writeTo(dir, 'src/b.tsx', "/*\n * ReactDOM.render(x)\n * <input ref=\"a\" />\n */\n"));
});

test('framework-rules: forme valide non segnalano', () => {
  const dir = project(react(19));
  assertAllows(dir, EDIT, writeTo(dir, 'src/a.tsx', [
    'root.render(<App />);',
    'const a = <input ref={inputRef} />;',
    'const s = "ReactDOM.render(";',
    "import { act } from 'react';",
    'static contextType = Ctx;',
    '',
  ].join('\n')));
});

test('framework-rules: React non attiva le regole Angular', () => {
  const dir = project(react(19));
  assertAllows(dir, EDIT, writeTo(dir, 'src/a.tsx', 'constructor(private svc: Service) {}\n'));
});

test('post-edit: un file .jsx e uno .js sono controllati', () => {
  const dir = project(react(19));
  assertWarns(dir, EDIT, writeTo(dir, 'src/a.jsx', 'const x = cond ? 1 : 2;\n'), 'ternario');
  assertWarns(dir, EDIT, writeTo(dir, 'src/b.js', 'const x = cond ? 1 : 2;\n'), 'ternario');
  assertWarns(dir, EDIT, writeTo(dir, 'src/c.mjs', 'const x = cond ? 1 : 2;\n'), 'ternario');
  assertWarns(dir, EDIT, writeTo(dir, 'src/d.cjs', 'const x = cond ? 1 : 2;\n'), 'ternario');
});

test('post-edit: un .d.ts resta escluso', () => {
  const dir = project(react(19));
  assertAllows(dir, EDIT, writeTo(dir, 'src/a.d.ts', 'const x = cond ? 1 : 2;\n'));
});

test('post-edit: React in JavaScript segnala ReactDOM.render', () => {
  const dir = project(react(19));
  assertWarns(dir, EDIT, writeTo(dir, 'src/index.js', 'ReactDOM.render(<App />, el);\n'), 'createRoot');
});

test('post-edit: un file non di codice resta escluso', () => {
  const dir = project(react(19));
  assertAllows(dir, EDIT, writeTo(dir, 'src/a.json', 'const x = cond ? 1 : 2;\n'));
});
