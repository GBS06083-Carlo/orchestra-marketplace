// Preset e template: ogni framework dichiara le chiavi richieste, e il
// template non porta righe di un framework solo.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../../lib');

const PLUGIN = path.resolve(__dirname, '..', '..', '..');
const read = rel => fs.readFileSync(path.join(PLUGIN, rel), 'utf8');
const readJson = rel => JSON.parse(read(rel));
const valueAt = (obj, dotted) => dotted.split('.').reduce((acc, key) => acc?.[key], obj);

['angular', 'react'].forEach(framework => {
  test(`presets: ${framework} dichiara tutte le chiavi richieste`, () => {
    const preset = readJson(`presets/${framework}/frontend-kit.json`);
    lib.REQUIRED_KEYS.forEach(key => {
      assert.notStrictEqual(valueAt(preset, key), undefined, `${framework}: manca ${key}`);
    });
  });

  test(`presets: ${framework} ha regole e testing con la soglia di versione`, () => {
    assert.ok(read(`presets/${framework}/rules.md`).length > 0);
    assert.ok(read(`presets/${framework}/testing.md`).length > 0);
  });
});

test('presets: react dichiara il proprio framework e non valori non confermati', () => {
  const preset = readJson('presets/react/frontend-kit.json');
  assert.strictEqual(preset.framework.name, 'react');
  assert.strictEqual(preset.framework.version, null);
  assert.strictEqual(preset.i18n.dir, null);
  assert.strictEqual(preset.test.threshold, 95);
});

test('presets: il template non cita API Angular né assume TypeScript nel testing', () => {
  const template = read('presets/CLAUDE.md.template');
  ['TestBed', 'HttpTestingController', 'fakeAsync', 'as any', 'spec.ts', '@Input', '`protected`'].forEach(word => {
    assert.ok(!template.includes(word), `il template cita ${word}`);
  });
  assert.ok(template.includes('{{TESTING_FRAMEWORK_RULES}}'));
});

test('presets: le regole Angular spostate dal template stanno nel preset Angular', () => {
  const text = read('presets/angular/rules.md');
  ['`@Input`/`@Output`', 'helper `protected` delle classi base'].forEach(fragment => {
    assert.ok(text.includes(fragment), `manca ${fragment}`);
  });
});

test('presets: il testing Angular conserva le regole spostate dal template', () => {
  const text = read('presets/angular/testing.md');
  ['TestBed.configureTestingModule', 'HttpTestingController', 'fakeAsync', "component['privateProp']", '.spec.ts'].forEach(word => {
    assert.ok(text.includes(word), `manca ${word}`);
  });
});

test('presets: il testing e le regole React non citano Angular', () => {
  ['presets/react/testing.md', 'presets/react/rules.md'].forEach(file => {
    const text = read(file);
    ['TestBed', 'Angular', 'inject()'].forEach(word => {
      assert.ok(!text.includes(word), `${file} cita ${word}`);
    });
  });
});

test('presets: le regole React hanno una sezione per soglia fino alla 19', () => {
  const text = read('presets/react/rules.md');
  ['## Sempre', '## Da React 16.8', '## Da React 18', '## Da React 19'].forEach(heading => {
    assert.ok(text.includes(heading), `manca ${heading}`);
  });
});

test('presets: il DS unico dichiara il wrapper React e gli import dagli export del pacchetto', () => {
  const ds = readJson('presets/design-system/ds-unico.json');
  assert.strictEqual(ds.angularOnly, false);
  assert.strictEqual(ds.react.wrapperPackage, '@fabrick/react-component-library');
  assert.deepStrictEqual(ds.react.peerPackages, ['@fabrick/component-library']);
  assert.deepStrictEqual(ds.react.imports, [
    '@fabrick/component-library',
    '@fabrick/component-library/style',
    '@fabrick/component-library/icons',
    '@fabrick/component-library/fonts',
    '@fabrick/component-library/variables',
  ]);
  assert.strictEqual(ds.react.globalStyles, undefined);
  assert.strictEqual(ds.react.commonStylesheetCandidates, undefined);
});

test('presets: la DLS resta solo Angular', () => {
  assert.strictEqual(readJson('presets/design-system/dls.json').angularOnly, true);
});

const SKILLS_AND_AGENTS = {
  'skills/init/SKILL.md': ['presets/<framework>/rules.md', 'react-i18next', 'tsconfig.json', '@fabrick/react-component-library', 'test.coverage.thresholds', '@fabrick/component-library/style', 'watch', 'test:coverage', '<lingua>/<namespace>', '`test.runner: null`'],
  'skills/new/SKILL.md': ['create vite', 'createRoot', 'eslint-plugin-jsx-a11y', 'jsdom', 'wrapper React', 'react.imports'],
  'skills/accessibility-check/SKILL.md': ['htmlFor', 'useId', 'aria-live'],
  'skills/i18n-sync/SKILL.md': ['<dir>/it/common.json', 'per namespace'],
  'agents/a11y-i18n-auditor.md': ['## JSX (React)', 'htmlFor', 'useId'],
  'agents/code-rules-reviewer.md': ['### Regole del framework', 'presets/<framework>/rules.md', 'scelte di team', 'installed_plugins.json', 'installPath'],
  'agents/spec-writer.md': ['presets/<framework>/testing.md', '.test.tsx', 'installed_plugins.json', 'installPath'],
};

// I fatti di un framework hanno una sola fonte, il preset: un agente che li
// ripete diverge dal preset alla prima modifica.
const SINGLE_SOURCE = {
  'agents/code-rules-reviewer.md': ['propTypes', 'allowSignalWrites', 'ReactDOM.render', 'isDevMode', 'createRoot', '@Input', '`protected`'],
  'agents/spec-writer.md': ['TestBed', 'HttpTestingController', 'react-dom/test-utils'],
};

Object.entries(SINGLE_SOURCE).forEach(([file, words]) => {
  test(`react: ${file} non duplica i fatti dei preset`, () => {
    const text = read(file);
    words.forEach(word => {
      assert.ok(!text.includes(word), `${file} ripete «${word}», che vive nel preset`);
    });
  });
});

Object.entries(SKILLS_AND_AGENTS).forEach(([file, fragments]) => {
  test(`react: ${file} documenta il supporto`, () => {
    const text = read(file);
    fragments.forEach(fragment => {
      assert.ok(text.includes(fragment), `${file}: manca «${fragment}»`);
    });
  });
});

test('react: un agente o una skill non prescrive scelte di team React', () => {
  ['presets/react/rules.md', 'presets/react/testing.md', 'agents/code-rules-reviewer.md', 'agents/spec-writer.md'].forEach(file => {
    const text = read(file);
    ['Redux', 'Zustand', 'TanStack', 'SWR', 'MSW obbligatorio'].forEach(word => {
      assert.ok(!text.includes(word), `${file} prescrive ${word}`);
    });
  });
});
