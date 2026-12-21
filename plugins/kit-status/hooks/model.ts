import type { Summary } from '../types'

export type Coverage = { lines: number; branches: number; functions: number }

/** Esito dell'ultima esecuzione dei test, come lo scrive `record-test-result.js` del kit. */
export type TestState = {
  at: number
  passed: boolean
  partial: boolean
  command: string
  head?: string
  coverage?: Coverage
  threshold?: number
}

/** Riga di stato di uno strumento, come la scrive `toolchain.js` del kit. */
export type ToolRow = {
  level: 'ok' | 'missing' | 'outdated' | 'unknown'
  what: string
}

/** Budget del team sul proxy LiteLLM, come lo scrive `litellm-budget.js` del kit. */
export type Budget = {
  at: number
  spend: number
  max: number
  resetAt: number | null
  projected: number | null
  keyBlocked: boolean
}

export type ModifiedFile = { path: string; mtime: number | null }

/** Esito dei test di un sottoprogetto, con lo stato git del suo repository. */
export type SubprojectTest = {
  name: string
  head: string | null
  modified: ModifiedFile[] | null
  test: TestState | null
}

export type SummaryInput = {
  branch: string | null
  head: string | null
  modified: ModifiedFile[] | null
  test: TestState | null
  /** Sottoprogetti dichiarati dalla radice; vuoto quando la sessione è dentro un progetto singolo. */
  subprojects: SubprojectTest[]
  rows: ToolRow[]
  budget: Budget | null
  /** Istante corrente, in millisecondi: serve a invecchiare il budget e a contare il tempo al reset. */
  now: number
}

type Target = { name: string | null; head: string | null; modified: ModifiedFile[] | null; test: TestState | null }

type Problem = { text: string; fix: string | null }

const LEVELS = ['ok', 'missing', 'outdated', 'unknown']
/** Skill del kit che installa e aggiorna gli strumenti: è l'unico rimedio che la banda propone per loro, al posto dei comandi grezzi. */
const DOCTOR_SKILL = '/frontend-kit:doctor'
const NEEDS_FIXING: Record<string, string> = { missing: 'manca', outdated: 'da aggiornare' }

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
/** Un budget letto da più di così non descrive più la situazione: si nasconde invece di mostrare un dato falso. */
const BUDGET_MAX_AGE = HOUR
/** Quota di budget oltre la quale il banner avvisa. */
const BUDGET_WARN = 0.9
/** Unità del tempo al reset, dalla più grande: la prima che ci sta nell'intervallo. */
const RESET_UNITS: [string, number][] = [
  ['g', 24 * HOUR],
  ['h', HOUR],
  ['m', MINUTE],
]

/**
 * @param text Testo da interpretare.
 * @returns Il valore JSON, o `null` se il testo non è JSON valido.
 */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * @param value Valore non verificato.
 * @returns `true` se è un oggetto semplice (non array, non null).
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * @param value Valore non verificato.
 * @returns `true` se è un numero finito.
 */
function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * @param value Valore non verificato letto da un file.
 * @returns La coverage con le tre metriche, o `null` se la forma è sbagliata.
 */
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
  if (typeof value.head === 'string') {
    state.head = value.head
  }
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
    // La cache è per utente: le righe per progetto sono dell'ultimo progetto diagnosticato, non di questo.
    if (row.scope === 'project') {
      return
    }
    rows.push({ level: row.level as ToolRow['level'], what: row.what })
  })
  return rows
}

/**
 * @param value Valore non verificato.
 * @returns Il numero, o `null` se non è un numero finito.
 */
function numberOrNull(value: unknown): number | null {
  if (isNumber(value)) {
    return value
  }
  return null
}

/**
 * Legge la cache del budget LiteLLM scritta dal kit. Il contenuto non è
 * verificato: spesa, tetto e istante di lettura sono obbligatori e il tetto deve
 * essere positivo (è il denominatore della percentuale); reset, stima e blocco
 * malformati si scartano senza invalidare il resto.
 * @param text Contenuto del file.
 * @returns Il budget, o `null` se il testo non è un budget valido.
 */
export function parseBudget(text: string): Budget | null {
  const value = parseJson(text)
  if (!isRecord(value) || !isNumber(value.at) || !isNumber(value.spend) || !isNumber(value.max) || value.max <= 0) {
    return null
  }
  return {
    at: value.at,
    spend: value.spend,
    max: value.max,
    resetAt: numberOrNull(value.resetAt),
    projected: numberOrNull(value.projected),
    keyBlocked: value.keyBlocked === true,
  }
}

/**
 * Legge i sottoprogetti dichiarati da `.claude/frontend-kit.json` della radice.
 * @param text Contenuto del file.
 * @returns I percorsi (relativi alla radice) dichiarati in `subprojects`; `[]` se assenti o malformati.
 */
export function parseSubprojects(text: string): string[] {
  const value = parseJson(text)
  if (!isRecord(value) || !Array.isArray(value.subprojects)) {
    return []
  }
  return value.subprojects.filter((entry): entry is string => typeof entry === 'string' && entry !== '')
}

/**
 * @param coverage Le tre metriche di coverage.
 * @returns La percentuale più bassa fra le tre.
 */
function worstCoverage(coverage: Coverage): number {
  return Math.min(coverage.lines, coverage.branches, coverage.functions)
}

/**
 * Una corsa parziale copre solo una parte dei file: la sua coverage non misura la soglia.
 * @param test Esito dei test.
 * @returns `true` se la corsa è completa, la coverage c'è e la metrica peggiore è sotto la soglia.
 */
function isBelowThreshold(test: TestState): boolean {
  if (test.partial || test.coverage === undefined || test.threshold === undefined) {
    return false
  }
  return worstCoverage(test.coverage) < test.threshold
}

/**
 * Un esito è vecchio se un file è stato modificato dopo la corsa, o se il commit
 * corrente non è più quello della corsa (commit, checkout, pull). Senza git, o
 * senza HEAD registrato, quel confronto non si può fare e vale come valido.
 * @param test Esito dei test.
 * @param modified File modificati con la loro data, o `null` fuori da un repository.
 * @param head Commit corrente, o `null` fuori da un repository.
 * @returns `true` se l'esito non vale più per l'albero attuale.
 */
function isStale(test: TestState, modified: ModifiedFile[] | null, head: string | null): boolean {
  if (test.head !== undefined && head !== null && test.head !== head) {
    return true
  }
  if (modified === null) {
    return false
  }
  return modified.some(file => file.mtime !== null && file.mtime > test.at)
}

/**
 * @param test Esito dei test.
 * @returns Il frammento ` cov X% (≥soglia)` per la riga di status, o `''` senza coverage o soglia, o per una corsa parziale.
 */
function coverageText(test: TestState): string {
  if (test.partial || test.coverage === undefined || test.threshold === undefined) {
    return ''
  }
  let sign = '≥'
  if (isBelowThreshold(test)) {
    sign = '<'
  }
  return ` cov ${worstCoverage(test.coverage)}% (${sign}${test.threshold})`
}

/**
 * Sceglie come descrivere l'esito dei test. Ordine: nessun esito, vecchio,
 * fallito o sotto soglia, parziale, valido. Un parziale non è mai ✓.
 * @param test Esito dei test, o `null` se non ce n'è uno.
 * @param modified File modificati con la loro data.
 * @param head Commit corrente, o `null`.
 * @returns Il frammento `test …` della riga di status.
 */
function describeTest(test: TestState | null, modified: ModifiedFile[] | null, head: string | null): string {
  if (test === null) {
    return 'test —'
  }
  if (isStale(test, modified, head)) {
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

/**
 * @param test Esito dei test.
 * @param modified File modificati con la loro data.
 * @param head Commit corrente, o `null`.
 * @returns Il problema da segnalare nella banda (test falliti o coverage sotto soglia), o `null`. Un esito vecchio non segnala nulla: non è un verdetto.
 */
function testProblem(test: TestState | null, modified: ModifiedFile[] | null, head: string | null): Problem | null {
  if (test === null || isStale(test, modified, head)) {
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

/**
 * @param targets Punti da cui leggere l'esito dei test.
 * @returns Un problema per ogni punto con test falliti o coverage sotto soglia, col nome del sottoprogetto se c'è.
 */
function testProblems(targets: Target[]): Problem[] {
  const problems: Problem[] = []
  targets.forEach(target => {
    const problem = testProblem(target.test, target.modified, target.head)
    if (problem === null) {
      return
    }
    let text = problem.text
    if (target.name !== null) {
      text = `${target.name}: ${problem.text}`
    }
    problems.push({ text, fix: problem.fix })
  })
  return problems
}

/**
 * @param rows Righe di stato degli strumenti.
 * @returns Un problema per ogni riga `missing` o `outdated`, che rimanda alla skill `DOCTOR_SKILL`.
 */
function toolProblems(rows: ToolRow[]): Problem[] {
  return rows
    .filter(row => NEEDS_FIXING[row.level] !== undefined)
    .map(row => ({ text: `${row.what}: ${NEEDS_FIXING[row.level]}`, fix: DOCTOR_SKILL }))
}

/**
 * @param rows Righe di stato degli strumenti.
 * @returns `kit —` senza righe, `kit ⚠` se una va sistemata, altrimenti `kit ✓`.
 */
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
 * @param budget Budget del team.
 * @param now Istante corrente, in millisecondi.
 * @returns `true` se è stato letto da non più di `BUDGET_MAX_AGE`.
 */
function isBudgetFresh(budget: Budget, now: number): boolean {
  return now - budget.at <= BUDGET_MAX_AGE
}

/**
 * @param budget Budget del team.
 * @returns Spesa e tetto arrotondati, nel formato `spesa/tetto`.
 */
function budgetAmounts(budget: Budget): string {
  return `${Math.round(budget.spend)}/${Math.round(budget.max)}`
}

/**
 * @param resetAt Istante del prossimo azzeramento, o `null` se non si conosce.
 * @param now Istante corrente, in millisecondi.
 * @returns Il tempo che manca, nell'unità più grande che ci sta (`4g`, `3h`, `45m`, `<1m`); `null` senza reset noto o con reset già passato.
 */
function timeToReset(resetAt: number | null, now: number): string | null {
  if (resetAt === null || resetAt <= now) {
    return null
  }
  const left = resetAt - now
  const unit = RESET_UNITS.find(([, size]) => left >= size)
  if (unit === undefined) {
    return '<1m'
  }
  return `${Math.floor(left / unit[1])}${unit[0]}`
}

/**
 * @param budget Budget del team, o `null` se la cache non c'è.
 * @param now Istante corrente, in millisecondi.
 * @returns I frammenti per la riga di status (percentuale con importi, stima, reset); `[]` senza budget o con un budget troppo vecchio.
 */
function describeBudget(budget: Budget | null, now: number): string[] {
  if (budget === null || !isBudgetFresh(budget, now)) {
    return []
  }
  const percent = Math.round((budget.spend / budget.max) * 100)
  const parts = [`budget LiteLLM ${percent}% ${budgetAmounts(budget)}`]
  if (budget.projected !== null) {
    parts.push(`stima a fine periodo ${budget.projected}`)
  }
  const reset = timeToReset(budget.resetAt, now)
  if (reset !== null) {
    parts.push(`reset tra ${reset}`)
  }
  return parts
}

/**
 * Il budget segnala la chiave bloccata e, in alternativa fra loro, tetto
 * raggiunto, soglia di avviso superata o stima oltre il tetto. Un budget vecchio
 * non è un verdetto: non segnala nulla.
 * @param budget Budget del team, o `null` se la cache non c'è.
 * @param now Istante corrente, in millisecondi.
 * @returns I problemi da segnalare nella banda; nessun comando di riparazione, perché dipendono da chi amministra il proxy.
 */
function budgetProblems(budget: Budget | null, now: number): Problem[] {
  if (budget === null || !isBudgetFresh(budget, now)) {
    return []
  }
  const problems: Problem[] = []
  if (budget.keyBlocked) {
    problems.push({ text: 'Chiave LiteLLM bloccata', fix: null })
  }
  const ratio = budget.spend / budget.max
  if (ratio >= 1) {
    problems.push({ text: `Budget LiteLLM esaurito (${budgetAmounts(budget)})`, fix: null })
  } else if (ratio >= BUDGET_WARN) {
    problems.push({ text: `Budget LiteLLM al ${Math.round(ratio * 100)}% (${budgetAmounts(budget)})`, fix: null })
  } else if (budget.projected !== null && budget.projected > budget.max) {
    const text = `Budget LiteLLM: stima ${budget.projected} su ${Math.round(budget.max)} a fine periodo (ipotesi lineare)`
    problems.push({ text, fix: null })
  }
  return problems
}

/**
 * Dalla radice di un workspace gli esiti stanno nei sottoprogetti. Quello della
 * radice resta il riferimento finché esiste; senza, contano solo i sottoprogetti
 * che hanno un esito.
 * @param input Ingresso del riassunto.
 * @returns I punti da cui leggere l'esito dei test; sempre almeno uno.
 */
function targetsOf(input: SummaryInput): Target[] {
  const root: Target = { name: null, head: input.head, modified: input.modified, test: input.test }
  const withTest = input.subprojects.filter(sub => sub.test !== null)
  if (input.test === null && withTest.length > 0) {
    return withTest
  }
  return [root, ...withTest]
}

/**
 * @param target Punto da cui leggere l'esito.
 * @returns La gravità, più bassa è più urgente: problema, vecchio, parziale, valido, nessun esito.
 */
function severity(target: Target): number {
  const { test, modified, head } = target
  if (test === null) {
    return 4
  }
  if (testProblem(test, modified, head) !== null) {
    return 0
  }
  if (isStale(test, modified, head)) {
    return 1
  }
  if (test.partial) {
    return 2
  }
  return 3
}

/**
 * @param target Punto da cui leggere l'esito.
 * @returns La percentuale di coverage più bassa fra le tre, o `Infinity` se la corsa è parziale o senza coverage: non ha un valore con cui confrontarla.
 */
function coverageRank(target: Target): number {
  const { test } = target
  if (test === null || test.partial || test.coverage === undefined) {
    return Infinity
  }
  return worstCoverage(test.coverage)
}

/**
 * A parità di gravità conta la coverage più bassa, così con più sottoprogetti la riga
 * mostra quello più lontano dalla soglia; a parità anche di quella resta il primo.
 * @param candidate Punto da confrontare.
 * @param current Punto attualmente il più urgente.
 * @returns `true` se `candidate` è più urgente di `current`.
 */
function isMoreUrgent(candidate: Target, current: Target): boolean {
  const difference = severity(candidate) - severity(current)
  if (difference !== 0) {
    return difference < 0
  }
  return coverageRank(candidate) < coverageRank(current)
}

/**
 * Riassume stato dei test e degli strumenti in una riga di status e, se serve
 * un intervento, in un banner. Con più sottoprogetti la riga mostra l'esito
 * più urgente, col nome del sottoprogetto; fra esiti ugualmente gravi, quello con
 * la coverage più bassa. I problemi dei test precedono quelli
 * degli strumenti, poi quelli del budget; gli altri si contano nel testo del banner.
 * @param input Branch, commit corrente, file modificati con la loro data, esito dei test (della radice e dei sottoprogetti), righe degli strumenti, budget LiteLLM e istante corrente.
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
  const targets = targetsOf(input)
  const worst = targets.reduce((a, b) => {
    if (isMoreUrgent(b, a)) {
      return b
    }
    return a
  })
  let owner = ''
  if (worst.name !== null) {
    owner = ` (${worst.name})`
  }
  parts.push(`${describeTest(worst.test, worst.modified, worst.head)}${owner}`)
  parts.push(describeKit(input.rows))
  parts.push(...describeBudget(input.budget, input.now))

  const problems = [...testProblems(targets), ...toolProblems(input.rows), ...budgetProblems(input.budget, input.now)]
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
