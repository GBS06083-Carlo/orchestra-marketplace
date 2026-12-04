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
  ['TestBed', 'HttpTestingController', 'fakeAsync', 'as any', 'spec.ts'].forEach(word => {
    assert.ok(!template.includes(word), `il template cita ${word}`);
  });
  assert.ok(template.includes('{{TESTING_FRAMEWORK_RULES}}'));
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

test('presets: il DS unico dichiara il wrapper React senza scegliere il foglio comune', () => {
  const ds = readJson('presets/design-system/ds-unico.json');
  assert.strictEqual(ds.angularOnly, false);
  assert.strictEqual(ds.react.wrapperPackage, '@fabrick/react-component-library');
  assert.deepStrictEqual(ds.react.peerPackages, ['@fabrick/component-library']);
  assert.strictEqual(ds.react.commonStylesheetCandidates.length, 2);
});

test('presets: la DLS resta solo Angular', () => {
  assert.strictEqual(readJson('presets/design-system/dls.json').angularOnly, true);
});
