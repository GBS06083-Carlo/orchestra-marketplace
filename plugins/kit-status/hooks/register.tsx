import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { parseStatusPaths, parseTestState, parseToolRows, summarize } from './model'
import type { ModifiedFile } from './model'

const TEST_STATE = '.claude/frontend-kit-last-test.json'
const TOOLCHAIN = '.cache/frontend-kit/toolchain.json'

const summaryAtom = atom({ plugin: 'kit-status', key: 'summary' } as const, null)

let home: string | null = null

/**
 * Legge un file di testo; un file assente o illeggibile vale testo vuoto.
 * @param $ Interfaccia del motore.
 * @param path Percorso assoluto.
 * @returns Il contenuto, o `''`.
 */
async function readText($: EngineInterface, path: string): Promise<string> {
  try {
    const content = await $.fs.read(path)
    if (typeof content === 'string') {
      return content
    }
  } catch {
    return ''
  }
  return ''
}

/**
 * Cartella home dell'utente, letta una volta sola dall'ambiente dell'host.
 * @param $ Interfaccia del motore.
 * @returns Il percorso, o `''` se non si legge.
 */
async function homeDir($: EngineInterface): Promise<string> {
  if (home === null) {
    const { stdout } = await $.process.run(['printenv', 'HOME'])
    home = stdout.trim()
  }
  return home
}

/**
 * Esegue git nella radice del progetto.
 * @param $ Interfaccia del motore.
 * @param root Radice del progetto.
 * @param args Argomenti di git.
 * @returns L'output, o `null` se git esce con errore (per esempio fuori da un repository).
 */
async function git($: EngineInterface, root: string, args: string[]): Promise<string | null> {
  const { exitCode, stdout } = await $.process.run(['git', ...args], { cwd: root })
  if (exitCode !== 0) {
    return null
  }
  return stdout
}

/**
 * Elenca i file modificati con la loro data di modifica; un file sparito dopo
 * l'elenco (per esempio cancellato) ha data `null`.
 * @param $ Interfaccia del motore.
 * @param root Radice del repository.
 * @param status Output di `git status --porcelain -z`.
 * @returns I file modificati.
 */
async function modifiedFiles($: EngineInterface, root: string, status: string): Promise<ModifiedFile[]> {
  return Promise.all(
    parseStatusPaths(status).map(async path => {
      try {
        const { mtimeMs } = await $.fs.stat(`${root}/${path}`)
        return { path, mtime: mtimeMs }
      } catch {
        return { path, mtime: null }
      }
    }),
  )
}

/**
 * Rilegge le sorgenti dello stato, lo riassume e lo mette in status line e nel
 * valore letto dalla banda. Uno stato non leggibile non deve disturbare la
 * sessione: l'errore lascia invariato ciò che è già mostrato.
 * @param $ Interfaccia del motore.
 * @returns Una promessa che si risolve a lettura e disegno finiti.
 */
async function refresh($: EngineInterface): Promise<void> {
  try {
    const root = await $.session.root()
    const branchText = await git($, root, ['branch', '--show-current'])
    // Git dà i percorsi relativi alla radice del repository, che può essere sopra quella della sessione.
    const head = (await git($, root, ['rev-parse', 'HEAD']))?.trim() || null
    const top = (await git($, root, ['rev-parse', '--show-toplevel']))?.trim() || root
    const statusText = await git($, root, ['status', '--porcelain', '-z', '--untracked-files=all'])
    let modified: ModifiedFile[] | null = null
    if (statusText !== null) {
      modified = await modifiedFiles($, top, statusText)
    }
    let branch: string | null = null
    if (branchText !== null) {
      branch = branchText.trim() || 'detached'
    }
    const summary = summarize({
      branch,
      head,
      modified,
      test: parseTestState(await readText($, `${root}/${TEST_STATE}`)),
      rows: parseToolRows(await readText($, `${await homeDir($)}/${TOOLCHAIN}`)),
    })
    await update($, summaryAtom, () => summary)
    $.ui.status(summary.line)
  } catch {
    return
  }
}

let isRunning = false
let isRepeated = false

/**
 * Avvia un refresh senza far attendere chi lo chiede: una tool call non aspetta
 * i processi git. Se uno è già in corso ne basta un altro dopo, per quanti
 * eventi arrivino nel frattempo.
 * @param $ Interfaccia del motore.
 * @returns Niente: il refresh prosegue da solo.
 */
function schedule($: EngineInterface): void {
  if (isRunning) {
    isRepeated = true
    return
  }
  isRunning = true
  void refresh($).finally(() => {
    isRunning = false
    if (isRepeated) {
      isRepeated = false
      schedule($)
    }
  })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    schedule($)
    return started
  })

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    schedule($)
    return ran
  })

  on('turn.complete', async ($, e, next) => {
    const completed = await next(e)
    schedule($)
    return completed
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const summary = await read($, summaryAtom)
    if (e.props.hasSurvey || summary === null || summary.banner === null) {
      return next(e)
    }
    const { Box, Text } = $.ui.resolve(e)
    const { text, fix } = summary.banner
    let hint = null
    if (fix !== null) {
      hint = <Text dimColor> → {fix}</Text>
    }
    return (
      <Box>
        <Text color="yellow">⚠ {text}</Text>
        {hint}
      </Box>
    )
  })
}
