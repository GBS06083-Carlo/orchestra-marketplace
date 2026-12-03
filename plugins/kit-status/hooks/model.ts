import type { Summary } from '../types'

export type Coverage = { lines: number; branches: number; functions: number }

/** Esito dell'ultima esecuzione dei test, come lo scrive `record-test-result.js` del kit. */
export type TestState = {
  at: number
  passed: boolean
  partial: boolean
  command: string
  coverage?: Coverage
  threshold?: number
}

/** Riga di stato di uno strumento, come la scrive `toolchain.js` del kit. */
export type ToolRow = {
  level: 'ok' | 'missing' | 'outdated' | 'unknown'
  what: string
  fix: string | null
}

export type ModifiedFile = { path: string; mtime: number | null }

export type SummaryInput = {
  branch: string | null
  modified: ModifiedFile[] | null
  test: TestState | null
  rows: ToolRow[]
}

type Problem = { text: string; fix: string | null }

const LEVELS = ['ok', 'missing', 'outdated', 'unknown']
const NEEDS_FIXING: Record<string, string> = { missing: 'manca', outdated: 'da aggiornare' }

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function readCoverage(value: unknown): Coverage | null {
  if (!isRecord(value) || !isNumber(value.lines) || !isNumber(value.branches) || !isNumber(value.functions)) {
    return null
  }
  return { lines: value.lines, branches: value.branches, functions: value.functions }
}

/**
 * Legge il file di stato dei test scritto dal kit. Il contenuto non è verificato:
 * JSON non valido o di forma sbagliata danno `null`; una coverage o una soglia
 * malformate si scartano senza invalidare il resto.
 * @param text Contenuto del file.
 * @returns Lo stato, o `null` se il testo non è uno stato valido.
 */
export function parseTestState(text: string): TestState | null {
  const value = parseJson(text)
  if (!isRecord(value) || !isNumber(value.at) || typeof value.passed !== 'boolean') {
    return null
  }
  if (typeof value.partial !== 'boolean' || typeof value.command !== 'string') {
    return null
  }
  const state: TestState = { at: value.at, passed: value.passed, partial: value.partial, command: value.command }
  const coverage = readCoverage(value.coverage)
  if (coverage !== null) {
    state.coverage = coverage
  }
  if (isNumber(value.threshold)) {
    state.threshold = value.threshold
  }
  return state
}

/**
 * Legge le righe di stato degli strumenti dalla cache del kit
 * (`~/.cache/frontend-kit/toolchain.json`, oggetto con un array `rows`).
 * @param text Contenuto del file.
 * @returns Le righe valide; `[]` se il testo non è nel formato atteso.
 */
export function parseToolRows(text: string): ToolRow[] {
  const value = parseJson(text)
  if (!isRecord(value) || !Array.isArray(value.rows)) {
    return []
  }
  const rows: ToolRow[] = []
  value.rows.forEach(row => {
    if (!isRecord(row) || typeof row.what !== 'string' || typeof row.level !== 'string' || !LEVELS.includes(row.level)) {
      return
    }
    let fix: string | null = null
    if (typeof row.fix === 'string') {
      fix = row.fix
    }
    rows.push({ level: row.level as ToolRow['level'], what: row.what, fix })
  })
  return rows
}

function worstCoverage(coverage: Coverage): number {
  return Math.min(coverage.lines, coverage.branches, coverage.functions)
}

function isBelowThreshold(test: TestState): boolean {
  if (test.coverage === undefined || test.threshold === undefined) {
    return false
  }
  return worstCoverage(test.coverage) < test.threshold
}

function isStale(test: TestState, modified: ModifiedFile[] | null): boolean {
  if (modified === null) {
    return false
  }
  return modified.some(file => file.mtime !== null && file.mtime > test.at)
}

function coverageText(test: TestState): string {
  if (test.coverage === undefined || test.threshold === undefined) {
    return ''
  }
  const sign = isBelowThreshold(test) ? '<' : '≥'
  return ` cov ${worstCoverage(test.coverage)}% (${sign}${test.threshold})`
}

/**
 * Sceglie come descrivere l'esito dei test. Ordine: nessun esito, vecchio,
 * fallito o sotto soglia, parziale, valido. Un parziale non è mai ✓.
 */
function describeTest(test: TestState | null, modified: ModifiedFile[] | null): string {
  if (test === null) {
    return 'test —'
  }
  if (isStale(test, modified)) {
    return 'test ? (da rieseguire)'
  }
  if (!test.passed || isBelowThreshold(test)) {
    return `test ✗${coverageText(test)}`
  }
  if (test.partial) {
    return 'test ? (parziale)'
  }
  return `test ✓${coverageText(test)}`
}

function testProblem(test: TestState | null, modified: ModifiedFile[] | null): Problem | null {
  if (test === null || isStale(test, modified)) {
    return null
  }
  if (isBelowThreshold(test) && test.coverage !== undefined) {
    const text = `Coverage sotto soglia: ${worstCoverage(test.coverage)}% (<${test.threshold}%)`
    return { text, fix: test.command }
  }
  if (!test.passed) {
    return { text: 'Test falliti', fix: test.command }
  }
  return null
}

function toolProblems(rows: ToolRow[]): Problem[] {
  return rows
    .filter(row => NEEDS_FIXING[row.level] !== undefined)
    .map(row => ({ text: `${row.what}: ${NEEDS_FIXING[row.level]}`, fix: row.fix }))
}

function describeKit(rows: ToolRow[]): string {
  if (rows.length === 0) {
    return 'kit —'
  }
  if (toolProblems(rows).length > 0) {
    return 'kit ⚠'
  }
  return 'kit ✓'
}

/**
 * Riassume stato dei test e degli strumenti in una riga di status e, se serve
 * un intervento, in un banner. Il problema dei test precede quelli degli
 * strumenti; gli altri si contano nel testo del banner.
 * @param input Branch, file modificati con la loro data, esito dei test, righe degli strumenti.
 * @returns La riga di status e il banner (`null` se non c'è nulla da sistemare).
 */
export function summarize(input: SummaryInput): Summary {
  const parts: string[] = []
  if (input.branch !== null) {
    parts.push(input.branch)
  }
  if (input.modified !== null) {
    parts.push(`${input.modified.length} modificati`)
  }
  parts.push(describeTest(input.test, input.modified))
  parts.push(describeKit(input.rows))

  const problems = toolProblems(input.rows)
  const failing = testProblem(input.test, input.modified)
  if (failing !== null) {
    problems.unshift(failing)
  }
  const line = parts.join(' · ')
  const [first, ...others] = problems
  if (first === undefined) {
    return { line, banner: null }
  }
  let text = first.text
  if (others.length > 0) {
    text = `${first.text} (+${others.length} altri)`
  }
  return { line, banner: { text, fix: first.fix } }
}

/**
 * Estrae i percorsi dall'output di `git status --porcelain -z`. Un rename o una
 * copia è seguito dal percorso originale, che non è più un file della tree.
 * @param text Output di git, voci separate da NUL.
 * @returns I percorsi dei file modificati, relativi alla radice del repository.
 */
export function parseStatusPaths(text: string): string[] {
  const entries = text.split('\0')
  const paths: string[] = []
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] ?? ''
    if (entry.length < 4) {
      continue
    }
    paths.push(entry.slice(3))
    if (entry[0] === 'R' || entry[0] === 'C') {
      i++
    }
  }
  return paths
}
