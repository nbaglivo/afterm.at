import { trace } from '@opentelemetry/api'
import { describe, expect, it } from 'vitest'
import { createLogger } from './log.ts'
import { markSensitive, withSensitiveScope } from './redact.ts'
import { setupTestTelemetry } from './testing.test-util.ts'

setupTestTelemetry()

function capture() {
  const lines: string[] = []
  return { lines, logger: createLogger((l) => lines.push(l)) }
}

describe('logger', () => {
  it('writes one json line with level and event', () => {
    const { lines, logger } = capture()
    logger.warn('thing.happened', { n: 1 })
    expect(lines).toHaveLength(1)
    const entry = JSON.parse(lines[0]!)
    expect(entry).toMatchObject({ level: 'warn', event: 'thing.happened', n: 1 })
    expect(new Date(entry.time).toISOString()).toBe(entry.time)
    expect(entry.trace_id).toBeUndefined()
  })

  it('adds trace and span ids inside a span', () => {
    const { lines, logger } = capture()
    trace.getTracer('t').startActiveSpan('s', (span) => {
      logger.info('inside')
      expect(JSON.parse(lines[0]!)).toMatchObject({
        trace_id: span.spanContext().traceId,
        span_id: span.spanContext().spanId,
      })
      span.end()
    })
  })

  it('serializes err with kind, message, stack, redacted', () => {
    const { lines, logger } = capture()
    withSensitiveScope(() => {
      markSensitive('Dinner at Luigi')
      logger.error('failed', { err: new TypeError('bad Dinner at Luigi') })
    })
    const entry = JSON.parse(lines[0]!)
    expect(entry.err).toBeUndefined()
    expect(entry.error.kind).toBe('TypeError')
    expect(entry.error.message).toBe('bad [redacted]')
    expect(entry.error.stack).toContain('TypeError')
    expect(entry.error.stack).not.toContain('Luigi')
  })

  it('serializes non-error err by typeof', () => {
    const { lines, logger } = capture()
    logger.error('failed', { err: 'boom' })
    expect(JSON.parse(lines[0]!).error).toMatchObject({ kind: 'string', message: 'boom' })
  })

  it('redacts string fields', () => {
    const { lines, logger } = capture()
    logger.info('x', { header: 'Bearer abc.def.ghi' })
    expect(JSON.parse(lines[0]!).header).toBe('[token]')
  })
})
