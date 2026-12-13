import { SpanStatusCode, trace } from '@opentelemetry/api'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reportError } from './errors.ts'
import { markSensitive, withSensitiveScope } from './redact.ts'
import { setupTestTelemetry } from './testing.test-util.ts'

const telemetry = setupTestTelemetry()

function lines() {
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  return { spy, parsed: () => spy.mock.calls.map((c) => JSON.parse(String(c[0]))) }
}

beforeEach(() => {
  telemetry.reset()
  vi.restoreAllMocks()
})

describe('reportError', () => {
  it('records the exception on the active span and sets ERROR', () => {
    const out = lines()
    trace.getTracer('t').startActiveSpan('s', (span) => {
      withSensitiveScope(() => {
        markSensitive('Dinner at Luigi')
        reportError('op.failed', new Error('nope Dinner at Luigi'), { id: 1 })
      })
      span.end()
    })
    const [span] = telemetry.spans()
    const exceptions = span!.events.filter((e) => e.name === 'exception')
    expect(exceptions).toHaveLength(1)
    expect(JSON.stringify(exceptions[0]!.attributes)).not.toContain('Luigi')
    expect(span!.status.code).toBe(SpanStatusCode.ERROR)
    expect(span!.status.message).toBe('nope [redacted]')
    expect(out.parsed()[0]).toMatchObject({ level: 'error', event: 'op.failed', id: 1 })
  })

  it('warn level logs warn and still records', () => {
    const out = lines()
    trace.getTracer('t').startActiveSpan('s', (span) => {
      reportError('op.slow', new Error('hm'), undefined, 'warn')
      span.end()
    })
    expect(out.parsed()[0].level).toBe('warn')
    expect(telemetry.spans()[0]!.events.some((e) => e.name === 'exception')).toBe(true)
  })

  it('without an active span it only logs', () => {
    const out = lines()
    reportError('op.failed', new Error('x'))
    expect(out.parsed()[0]).toMatchObject({ level: 'error', event: 'op.failed' })
    expect(telemetry.spans()).toHaveLength(0)
  })
})

