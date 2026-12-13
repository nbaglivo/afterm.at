import { describe, expect, it, vi } from 'vitest'
import { installCrashHandlers } from './crash.ts'
import { createLogger } from './log.ts'

type Event = 'uncaughtException' | 'unhandledRejection'

function setup(overrides: { flush?: () => Promise<void>; flushTimeoutMs?: number } = {}) {
  const handlers = new Map<Event, (err: unknown) => void>()
  const lines: string[] = []
  const exit = vi.fn()
  installCrashHandlers({
    on: (event, fn) => {
      handlers.set(event, fn)
    },
    log: createLogger((line) => lines.push(line)),
    flush: overrides.flush ?? (() => Promise.resolve()),
    exit,
    flushTimeoutMs: overrides.flushTimeoutMs,
  })
  return {
    crash: (event: Event, err: unknown) => handlers.get(event)!(err),
    lines: () => lines.map((line) => JSON.parse(line)),
    exit,
  }
}

describe('installCrashHandlers', () => {
  it('logs fatal and exits 1 after flush', async () => {
    let finishFlush!: () => void
    const flush = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishFlush = resolve
        }),
    )
    const app = setup({ flush })

    app.crash('uncaughtException', new Error('boom'))

    expect(flush).toHaveBeenCalledOnce()
    expect(app.exit).not.toHaveBeenCalled()
    expect(app.lines()[0]).toMatchObject({
      level: 'fatal',
      event: 'process.crash',
      origin: 'uncaughtException',
      error: { kind: 'Error', message: 'boom' },
    })

    finishFlush()
    await vi.waitFor(() => expect(app.exit).toHaveBeenCalledWith(1))
    expect(app.exit).toHaveBeenCalledOnce()
  })

  it('exits even if flush hangs', async () => {
    const app = setup({ flush: () => new Promise<void>(() => {}), flushTimeoutMs: 50 })

    app.crash('uncaughtException', new Error('stuck'))

    await vi.waitFor(() => expect(app.exit).toHaveBeenCalledWith(1), { timeout: 200 })
  })

  it('unhandled rejection is handled the same way', async () => {
    const flush = vi.fn(() => Promise.resolve())
    const app = setup({ flush })

    app.crash('unhandledRejection', 'plain reason')

    await vi.waitFor(() => expect(app.exit).toHaveBeenCalledWith(1))
    expect(flush).toHaveBeenCalledOnce()
    expect(app.lines()[0]).toMatchObject({
      level: 'fatal',
      event: 'process.crash',
      origin: 'unhandledRejection',
      error: { kind: 'string', message: 'plain reason' },
    })
  })

  it('a second crash during the flush exits at once', () => {
    const app = setup({ flush: () => new Promise<void>(() => {}) })

    app.crash('uncaughtException', new Error('first'))
    app.crash('uncaughtException', new Error('second'))

    expect(app.exit).toHaveBeenCalledWith(1)
    expect(app.lines()).toHaveLength(1)
  })
})
