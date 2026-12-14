import { expect, test } from 'claude-code/testing'

const BAND = { plugin: 'kit-status', component: 'AbovePrompt', props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 5,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 5 },
    view: {},
  },
} as const

const PASSED = { at: 1000, passed: true, partial: false, command: 'pnpm test' }
const OUTDATED = { level: 'outdated', what: 'graphify (CLI)', fix: 'pipx upgrade graphifyy' }

type World = {
  state?: string
  config?: string
  subState?: string
  toolchain?: string
  budget?: string
  git?: { exitCode: number; stdout: string; stderr?: string }
  mtimeMs?: number
  isBroken?: boolean
  top?: string
  head?: string
  gate?: Promise<void>
  stats?: string[]
  calls?: string[][]
}

function fake($: any, on: any, world: World) {
  const statuses: (string | undefined)[] = []
  const waiters: { count: number; resolve: () => void }[] = []
  const failure = { resolve: () => {} }
  const failed = new Promise<void>(resolve => {
    failure.resolve = resolve
  })
  const waitFor = (count: number) =>
    new Promise<void>(resolve => {
      if (statuses.length >= count) {
        resolve()
      } else {
        waiters.push({ count, resolve })
      }
    })
  on('session.root', () => ({ value: '/proj' }))
  on('ui.status', (_: unknown, e: { text: string | undefined }) => {
    statuses.push(e.text)
    waiters.filter(w => statuses.length >= w.count).forEach(w => w.resolve())
    return { value: undefined }
  })
  on('fs.read', (_: unknown, e: { path: string }) => {
    if (e.path === '/proj/.claude/frontend-kit-last-test.json' && world.state !== undefined) {
      return { value: world.state }
    }
    if (e.path === '/proj/.claude/frontend-kit.json' && world.config !== undefined) {
      return { value: world.config }
    }
    if (e.path === '/proj/app/.claude/frontend-kit-last-test.json' && world.subState !== undefined) {
      return { value: world.subState }
    }
    if (e.path === '/home/u/.cache/frontend-kit/toolchain.json' && world.toolchain !== undefined) {
      return { value: world.toolchain }
    }
    if (e.path === '/home/u/.cache/frontend-kit/litellm.json' && world.budget !== undefined) {
      return { value: world.budget }
    }
    throw new Error('ENOENT')
  })
  on('fs.stat', (_: unknown, e: { path: string }) => {
    world.stats?.push(e.path)
    return { value: { kind: 'file', size: 1, mtimeMs: world.mtimeMs ?? 0, isLink: false, version: 1 } }
  })
  on('process.run', async (_: unknown, e: { argv: string[] }) => {
    if (world.gate !== undefined && e.argv[1] === 'status') {
      await world.gate
    }
    if (world.isBroken) {
      failure.resolve()
      throw new Error('git manca')
    }
    world.calls?.push([...e.argv])
    if (e.argv[0] === 'printenv') {
      return { value: { exitCode: 0, stdout: '/home/u\n', stderr: '' } }
    }
    if (e.argv[1] === 'rev-parse' && e.argv[2] === 'HEAD') {
      return { value: { exitCode: 0, stdout: `${world.head ?? 'aaa'}\n`, stderr: '' } }
    }
    if (e.argv[1] === 'rev-parse') {
      return { value: { exitCode: 0, stdout: `${world.top ?? '/proj'}\n`, stderr: '' } }
    }
    if (e.argv[1] === 'branch') {
      return { value: { exitCode: world.git?.exitCode ?? 0, stdout: 'develop\n', stderr: '' } }
    }
    return { value: world.git ?? { exitCode: 0, stdout: '', stderr: '' } }
  })
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  return { statuses, waitFor, failed }
}

const START = { cwd: '/proj', surface: 'terminal', isInteractive: true } as const

test('la status line riporta lo stato calcolato', async ($, on) => {
  const world: World = { state: JSON.stringify(PASSED), toolchain: JSON.stringify({ rows: [] }), git: { exitCode: 0, stdout: ' M a.ts\0', stderr: '' }, mtimeMs: 500 }
  const { statuses, waitFor, failed } = fake($, on, world)

  await $.session.start(START)
  await waitFor(1)

  expect(statuses.at(-1)).toBe('develop · 1 modificati · test ✓ · kit —')
})

test('la banda compare con uno strumento da sistemare', async ($, on) => {
  const world: World = { state: JSON.stringify(PASSED), toolchain: JSON.stringify({ rows: [OUTDATED] }) }
  const { waitFor } = fake($, on, world)
  await $.session.start(START)
  await waitFor(1)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  expect((await ui.find({ type: 'Text', text: /graphify \(CLI\): da aggiornare/ }))?.text).toContain('da aggiornare')
  expect((await ui.find({ type: 'Text', text: /pipx upgrade graphifyy/ }))?.text).toContain('pipx upgrade graphifyy')
  await ui.unmount()
})

test('la banda non compare con tutto a posto', async ($, on) => {
  const world: World = { state: JSON.stringify(PASSED), toolchain: JSON.stringify({ rows: [{ level: 'ok', what: 'x', fix: null }] }) }
  const { waitFor } = fake($, on, world)
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start(START)
  await waitFor(1)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  expect(await ui.find({ type: 'Text', text: /⚠/ })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  await ui.unmount()
})

test('un errore di lettura non lancia e la riga degrada', async ($, on) => {
  const { statuses, waitFor, failed } = fake($, on, { isBroken: true })

  await $.session.start(START)
  await failed

  expect(statuses.length).toBe(0)
})

test('senza git la riga non conta le modifiche', async ($, on) => {
  const world: World = { state: JSON.stringify(PASSED), toolchain: JSON.stringify({ rows: [] }), git: { exitCode: 128, stdout: '', stderr: 'not a repo' } }
  const { statuses, waitFor, failed } = fake($, on, world)

  await $.session.start(START)
  await waitFor(1)

  expect(statuses.at(-1)).toBe('test ✓ · kit —')
})

test('i percorsi di git si risolvono dalla radice del repository, non da quella della sessione', async ($, on) => {
  const stats: string[] = []
  const world: World = { state: JSON.stringify(PASSED), toolchain: JSON.stringify({ rows: [] }), git: { exitCode: 0, stdout: ' M apps/web/a.ts\0', stderr: '' }, top: '/repo', stats, mtimeMs: 2000 }
  const { statuses, waitFor, failed } = fake($, on, world)

  await $.session.start(START)
  await waitFor(1)

  expect(stats).toEqual(['/repo/apps/web/a.ts'])
  expect(statuses.at(-1)).toBe('develop · 1 modificati · test ? (da rieseguire) · kit —')
})

test('git status elenca ogni file non tracciato, non solo la cartella', async ($, on) => {
  const calls: string[][] = []
  const { waitFor } = fake($, on, { state: JSON.stringify(PASSED), calls })

  await $.session.start(START)
  await waitFor(1)

  const status = calls.find(argv => argv[1] === 'status')
  expect(status).toContain('--untracked-files=all')
})

test('un HEAD cambiato dopo l\'esito lo rende vecchio', async ($, on) => {
  const world: World = { state: JSON.stringify({ ...PASSED, head: 'aaa' }), toolchain: JSON.stringify({ rows: [] }), head: 'bbb' }
  const { statuses, waitFor, failed } = fake($, on, world)

  await $.session.start(START)
  await waitFor(1)

  expect(statuses.at(-1)).toBe('develop · 0 modificati · test ? (da rieseguire) · kit —')
})

test('il refresh non fa attendere la sessione e le richieste ravvicinate si fondono', async ($, on) => {
  let release!: () => void
  const gate = new Promise<void>(resolve => {
    release = resolve
  })
  const calls: string[][] = []
  const { statuses, waitFor, failed } = fake($, on, { state: JSON.stringify(PASSED), toolchain: JSON.stringify({ rows: [] }), gate, calls })
  on('tool.call', () => ({ result: {} }))

  await $.session.start(START)
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(statuses.length).toBe(0)

  release()
  await waitFor(2)

  expect(statuses.at(-1)).toBe('develop · 0 modificati · test ✓ · kit —')
  expect(calls.filter(argv => argv[1] === 'status').length).toBe(2)
})

test("dalla radice di un workspace legge anche l'esito scritto nel sottoprogetto", async ($, on) => {
  const world: World = { config: JSON.stringify({ subprojects: ['app'] }), subState: JSON.stringify({ ...PASSED, passed: false }), toolchain: JSON.stringify({ rows: [] }) }
  const { statuses, waitFor } = fake($, on, world)

  await $.session.start(START)
  await waitFor(1)

  expect(statuses.at(-1)).toBe('develop · 0 modificati · test ✗ (app) · kit —')
})

function budgetCache(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({ at: Date.now(), spend: 353, max: 2000, resetAt: null, projected: null, keyBlocked: false, ...overrides })
}

test('la status line riporta il budget LiteLLM letto dalla cache del kit', async ($, on) => {
  const world: World = { state: JSON.stringify(PASSED), toolchain: JSON.stringify({ rows: [] }), budget: budgetCache() }
  const { statuses, waitFor } = fake($, on, world)

  await $.session.start(START)
  await waitFor(1)

  expect(statuses.at(-1)).toBe('develop · 0 modificati · test ✓ · kit — · budget 18% 353/2000')
})

test('la banda avvisa quando il budget LiteLLM supera la soglia', async ($, on) => {
  const world: World = { state: JSON.stringify(PASSED), toolchain: JSON.stringify({ rows: [] }), budget: budgetCache({ spend: 1900 }) }
  const { waitFor } = fake($, on, world)
  await $.session.start(START)
  await waitFor(1)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  expect((await ui.find({ type: 'Text', text: /Budget LiteLLM al 95% \(1900\/2000\)/ }))?.text).toContain('95%')
  await ui.unmount()
})

test('un budget LiteLLM letto più di un\'ora fa non compare', async ($, on) => {
  const old = budgetCache({ at: Date.now() - 2 * 60 * 60 * 1000, spend: 1990 })
  const stale = fake($, on, { state: JSON.stringify(PASSED), toolchain: JSON.stringify({ rows: [] }), budget: old })

  await $.session.start(START)
  await stale.waitFor(1)

  expect(stale.statuses.at(-1)).toBe('develop · 0 modificati · test ✓ · kit —')
})
