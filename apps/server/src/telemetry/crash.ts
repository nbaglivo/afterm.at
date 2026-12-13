import type { Logger } from './log.ts'

export type CrashDeps = {
  on(event: 'uncaughtException' | 'unhandledRejection', fn: (err: unknown) => void): void
  log: Logger
  flush: () => Promise<void>
  exit: (code: number) => void
  flushTimeoutMs?: number
}

/** Logs a crash as one fatal line, flushes telemetry for a bounded time, then exits 1. */
export function installCrashHandlers({ on, log, flush, exit, flushTimeoutMs = 2000 }: CrashDeps): void {
  let crashing = false
  const handle = (origin: 'uncaughtException' | 'unhandledRejection') => (err: unknown) => {
    if (crashing) {
      exit(1)
      return
    }
    crashing = true
    log.fatal('process.crash', { err, origin })
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, flushTimeoutMs)
    })
    const flushed = new Promise<void>((resolve) => resolve(flush())).catch(() => {})
    Promise.race([flushed, timeout]).finally(() => {
      clearTimeout(timer)
      exit(1)
    })
  }
  on('uncaughtException', handle('uncaughtException'))
  on('unhandledRejection', handle('unhandledRejection'))
}
