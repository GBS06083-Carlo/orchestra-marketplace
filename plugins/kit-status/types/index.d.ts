export type Banner = { text: string; fix: string | null }
export type Summary = { line: string; banner: Banner | null }

declare module 'claude-code' {
  interface PluginState {
    'kit-status': { summary: Summary | null }
  }
}
