import { expect, test } from 'claude-code/testing'

import { parseStatusPaths, parseSubprojects, parseTestState, parseToolRows, summarize } from './model'
import type { TestState, ToolRow } from './model'

const OK_ROW: ToolRow = { level: 'ok', what: 'rtk (CLI)', fix: null }
const OUTDATED: ToolRow = { level: 'outdated', what: 'graphify (CLI)', fix: 'pipx upgrade graphifyy' }
const MISSING: ToolRow = { level: 'missing', what: 'caveman (CLI)', fix: 'brew install caveman' }
const PASSED: TestState = { at: 1000, passed: true, partial: false, command: 'pnpm test' }
const COVERED: TestState = { ...PASSED, coverage: { lines: 100, branches: 99.5, functions: 100 }, threshold: 95 }
const NO_FILES: { path: string; mtime: number | null }[] = []

function input(overrides: Partial<Parameters<typeof summarize>[0]> = {}) {
  return { branch: 'develop', head: null, modified: NO_FILES, test: PASSED, subprojects: [], rows: [OK_ROW], ...overrides }
}

test('parseTestState legge uno stato valido con coverage', () => {
  expect(parseTestState(JSON.stringify(COVERED))).toEqual(COVERED)
})

test('parseTestState rifiuta JSON non valido, vuoto o di tipo sbagliato', () => {
  expect(parseTestState('non json')).toBe(null)
  expect(parseTestState('')).toBe(null)
  expect(parseTestState('[]')).toBe(null)
  expect(parseTestState('null')).toBe(null)
  expect(parseTestState(JSON.stringify({ at: 'ieri', passed: true, partial: false, command: 'x' }))).toBe(null)
  expect(parseTestState(JSON.stringify({ at: 1, passed: 'sì', partial: false, command: 'x' }))).toBe(null)
})

test('parseTestState scarta una coverage malformata senza invalidare lo stato', () => {
  const parsed = parseTestState(JSON.stringify({ ...PASSED, coverage: { lines: 'molta' }, threshold: 'alta' }))
  expect(parsed).toEqual(PASSED)
})

test('parseToolRows legge le righe della cache del kit', () => {
  const text = JSON.stringify({ at: 1, versions: {}, rows: [OK_ROW, OUTDATED, MISSING] })
  expect(parseToolRows(text)).toEqual([OK_ROW, OUTDATED, MISSING])
})

test('parseToolRows rifiuta un array al posto dell\'oggetto e JSON non valido', () => {
  expect(parseToolRows(JSON.stringify([OK_ROW]))).toEqual([])
  expect(parseToolRows('non json')).toEqual([])
  expect(parseToolRows('')).toEqual([])
  expect(parseToolRows(JSON.stringify({ rows: 'no' }))).toEqual([])
})

test('parseToolRows scarta le righe malformate e porta a null un fix non testuale', () => {
  const rows = [OK_ROW, { level: 'boh', what: 'x' }, { level: 'missing' }, 3, { level: 'missing', what: 'y', fix: 7 }]
  expect(parseToolRows(JSON.stringify({ rows }))).toEqual([OK_ROW, { level: 'missing', what: 'y', fix: null }])
})

test('summarize: tutto a posto con coverage', () => {
  const result = summarize(input({ test: COVERED }))
  expect(result.line).toBe('develop · 0 modificati · test ✓ cov 99.5% (≥95) · kit ✓')
  expect(result.banner).toBe(null)
})

test('summarize: nessun esito dei test e nessuna cache', () => {
  expect(summarize(input({ test: null, rows: [] })).line).toBe('develop · 0 modificati · test — · kit —')
})

test('summarize: esito passato senza coverage', () => {
  expect(summarize(input()).line).toBe('develop · 0 modificati · test ✓ · kit ✓')
})

test('summarize: senza git non conta le modifiche e non dichiara vecchio', () => {
  const result = summarize(input({ branch: null, modified: null }))
  expect(result.line).toBe('test ✓ · kit ✓')
})

test('summarize: un file modificato dopo l\'esito lo rende vecchio', () => {
  const result = summarize(input({ modified: [{ path: 'a.ts', mtime: 2000 }] }))
  expect(result.line).toBe('develop · 1 modificati · test ? (da rieseguire) · kit ✓')
  expect(result.banner).toBe(null)
})

test('summarize: ignora un mtime null o precedente all\'esito', () => {
  const result = summarize(input({ modified: [{ path: 'gone.ts', mtime: null }, { path: 'b.ts', mtime: 999 }] }))
  expect(result.line).toBe('develop · 2 modificati · test ✓ · kit ✓')
})

test('summarize: un esito parziale non è mai ✓', () => {
  const result = summarize(input({ test: { ...PASSED, partial: true } }))
  expect(result.line).toBe('develop · 0 modificati · test ? (parziale) · kit ✓')
})

test('summarize: test falliti danno ✗ e banda con il comando di test', () => {
  const result = summarize(input({ test: { ...PASSED, passed: false } }))
  expect(result.line).toBe('develop · 0 modificati · test ✗ · kit ✓')
  expect(result.banner).toEqual({ text: 'Test falliti', fix: 'pnpm test' })
})

test('summarize: coverage sotto soglia mostra la metrica peggiore', () => {
  const test = { ...COVERED, passed: false, coverage: { lines: 100, branches: 90, functions: 100 } }
  const result = summarize(input({ test }))
  expect(result.line).toBe('develop · 0 modificati · test ✗ cov 90% (<95) · kit ✓')
  expect(result.banner).toEqual({ text: 'Coverage sotto soglia: 90% (<95%)', fix: 'pnpm test' })
})

test('summarize: coverage sotto soglia anche con esito passato', () => {
  const test = { ...COVERED, coverage: { lines: 100, branches: 90, functions: 100 } }
  expect(summarize(input({ test })).line).toBe('develop · 0 modificati · test ✗ cov 90% (<95) · kit ✓')
})

test('summarize: uno strumento da aggiornare dà ⚠ e banda col suo fix', () => {
  const result = summarize(input({ rows: [OK_ROW, OUTDATED] }))
  expect(result.line).toBe('develop · 0 modificati · test ✓ · kit ⚠')
  expect(result.banner).toEqual({ text: 'graphify (CLI): da aggiornare', fix: 'pipx upgrade graphifyy' })
})

test('summarize: lo stato unknown non genera allarme', () => {
  const result = summarize(input({ rows: [{ level: 'unknown', what: 'x', fix: null }] }))
  expect(result.line).toBe('develop · 0 modificati · test ✓ · kit ✓')
  expect(result.banner).toBe(null)
})

test('summarize: più problemi mettono prima i test e contano gli altri', () => {
  const failed = { ...PASSED, passed: false }
  const result = summarize(input({ test: failed, rows: [OUTDATED, MISSING] }))
  expect(result.banner).toEqual({ text: 'Test falliti (+2 altri)', fix: 'pnpm test' })
  const toolsOnly = summarize(input({ rows: [OUTDATED, MISSING] }))
  expect(toolsOnly.banner).toEqual({ text: 'graphify (CLI): da aggiornare (+1 altri)', fix: 'pipx upgrade graphifyy' })
})

test('summarize: una riga senza fix dà un banner senza comando', () => {
  const result = summarize(input({ rows: [{ level: 'missing', what: 'forge', fix: null }] }))
  expect(result.banner).toEqual({ text: 'forge: manca', fix: null })
})

test('parseStatusPaths legge i percorsi di git status -z', () => {
  const text = ' M src/a.ts\0?? new file.ts\0A  b.ts\0'
  expect(parseStatusPaths(text)).toEqual(['src/a.ts', 'new file.ts', 'b.ts'])
})

test('parseStatusPaths salta il percorso originale di un rename', () => {
  expect(parseStatusPaths('R  nuovo.ts\0vecchio.ts\0 M a.ts\0')).toEqual(['nuovo.ts', 'a.ts'])
})

test('parseStatusPaths ignora voci vuote o troppo corte', () => {
  expect(parseStatusPaths('')).toEqual([])
  expect(parseStatusPaths('\0 M\0 M ok.ts\0')).toEqual(['ok.ts'])
})

test('parseToolRows scarta le righe per progetto: la cache è per utente e può venire da un altro progetto', () => {
  const rows = [OK_ROW, { level: 'outdated', what: 'graphify (hook-guard altro)', fix: 'x', scope: 'project' }]
  expect(parseToolRows(JSON.stringify({ rows }))).toEqual([OK_ROW])
})

test('parseTestState legge head e scarta uno non testuale', () => {
  expect(parseTestState(JSON.stringify({ ...PASSED, head: 'abc' }))).toEqual({ ...PASSED, head: 'abc' })
  expect(parseTestState(JSON.stringify({ ...PASSED, head: 7 }))).toEqual(PASSED)
})

test('summarize: un HEAD diverso da quello dell\'esito lo rende vecchio', () => {
  const result = summarize(input({ test: { ...PASSED, head: 'aaa' }, head: 'bbb' }))
  expect(result.line).toBe('develop · 0 modificati · test ? (da rieseguire) · kit ✓')
  expect(result.banner).toBe(null)
})

test('summarize: lo stesso HEAD, o un HEAD non confrontabile, non rende vecchio', () => {
  expect(summarize(input({ test: { ...PASSED, head: 'aaa' }, head: 'aaa' })).line).toContain('test ✓')
  expect(summarize(input({ test: PASSED, head: 'bbb' })).line).toContain('test ✓')
  expect(summarize(input({ test: { ...PASSED, head: 'aaa' }, head: null })).line).toContain('test ✓')
})

test('summarize: un parziale passato con coverage bassa non è un allarme', () => {
  const test = { ...COVERED, partial: true, coverage: { lines: 30, branches: 30, functions: 30 } }
  const result = summarize(input({ test }))
  expect(result.line).toBe('develop · 0 modificati · test ? (parziale) · kit ✓')
  expect(result.banner).toBe(null)
})

test('summarize: un parziale fallito è ✗ senza coverage', () => {
  const test = { ...COVERED, partial: true, passed: false }
  const result = summarize(input({ test }))
  expect(result.line).toBe('develop · 0 modificati · test ✗ · kit ✓')
  expect(result.banner).toEqual({ text: 'Test falliti', fix: 'pnpm test' })
})

const FAILED: TestState = { at: 1000, passed: false, partial: false, command: 'pnpm test' }
const sub = (name: string, test: TestState | null) => ({ name, head: null, modified: NO_FILES, test })

test('parseSubprojects legge i percorsi dichiarati e scarta il resto', () => {
  expect(parseSubprojects('{"subprojects":["a","b"]}')).toEqual(['a', 'b'])
  expect(parseSubprojects('{"subprojects":["a",1,""]}')).toEqual(['a'])
  expect(parseSubprojects('{"subprojects":"a"}')).toEqual([])
  expect(parseSubprojects('{}')).toEqual([])
  expect(parseSubprojects('[]')).toEqual([])
  expect(parseSubprojects('non json')).toEqual([])
})

test('summarize: dalla radice senza esito proprio conta quello dei sottoprogetti', () => {
  const result = summarize(input({ branch: null, modified: null, test: null, subprojects: [sub('checkout', PASSED), sub('dls', null)] }))
  expect(result.line).toBe('test ✓ (checkout) · kit ✓')
  expect(result.banner).toBe(null)
})

test('summarize: un sottoprogetto fallito non è coperto da uno passato', () => {
  const result = summarize(input({ test: null, subprojects: [sub('checkout', PASSED), sub('auth', FAILED)] }))
  expect(result.line).toBe('develop · 0 modificati · test ✗ (auth) · kit ✓')
  expect(result.banner).toEqual({ text: 'auth: Test falliti', fix: 'pnpm test' })
})

test('summarize: più sottoprogetti falliti si contano nel banner', () => {
  const result = summarize(input({ test: null, subprojects: [sub('a', FAILED), sub('b', FAILED)] }))
  expect(result.banner).toEqual({ text: 'a: Test falliti (+1 altri)', fix: 'pnpm test' })
})

test('summarize: a parità di gravità vince il primo, e un esito vecchio batte uno parziale', () => {
  const stale = { ...sub('b', PASSED), modified: [{ path: 'x.ts', mtime: 2000 }] }
  const partial = sub('a', { ...PASSED, partial: true })
  expect(summarize(input({ test: null, subprojects: [partial, stale] })).line).toContain('test ? (da rieseguire) (b)')
  expect(summarize(input({ test: null, subprojects: [sub('a', PASSED), sub('b', PASSED)] })).line).toContain('test ✓ (a)')
})

test("summarize: l'esito della radice resta il riferimento e i sottoprogetti senza esito si ignorano", () => {
  const result = summarize(input({ subprojects: [sub('a', null)] }))
  expect(result.line).toBe('develop · 0 modificati · test ✓ · kit ✓')
})
