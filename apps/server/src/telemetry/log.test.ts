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

  it('redacts nested strings at any depth', () => {
    const { lines, logger } = capture()
    withSensitiveScope(() => {
      markSensitive('Dinner at Luigi')
      logger.info('x', { body: { title: 'Dinner at Luigi' }, list: ['Dinner at Luigi'] })
    })
    expect(lines[0]).not.toContain('Luigi')
    expect(JSON.parse(lines[0]!)).toMatchObject({ body: { title: '[redacted]' }, list: ['[redacted]'] })
  })

  it('keeps dates as iso strings and redacts shared references', () => {
    const { lines, logger } = capture()
    const at = new Date('2026-12-13T10:00:00.000Z')
    withSensitiveScope(() => {
      markSensitive('Dinner at Luigi')
      const shared = { title: 'Dinner at Luigi' }
      logger.info('x', { at, a: shared, b: shared, list: [shared, shared] })
    })
    const entry = JSON.parse(lines[0]!)
    expect(entry.at).toBe('2026-12-13T10:00:00.000Z')
    expect(lines[0]).not.toContain('Luigi')
    expect(entry.b).toEqual({ title: '[redacted]' })
  })

  it('redacts class instances and survives self-returning toJSON', () => {
    const { lines, logger } = capture()
    class Booking {
      title = 'Dinner at Luigi'
    }
    const selfish = {
      toJSON() {
        return this
      },
    }
    withSensitiveScope(() => {
      markSensitive('Dinner at Luigi')
      logger.info('x', { booking: new Booking(), selfish })
    })
    expect(lines[0]).not.toContain('Luigi')
    expect(JSON.parse(lines[0]!).booking).toEqual({ title: '[redacted]' })
  })

  it('never throws on unserializable fields', () => {
    const { lines, logger } = capture()
    const loop: Record<string, unknown> = {}
    loop.self = loop
    expect(() => logger.info('x', { loop })).not.toThrow()
    expect(() => logger.info('y', { n: 1n })).not.toThrow()
    expect(JSON.parse(lines[0]!)).toMatchObject({ event: 'x', loop: { self: '[circular]' } })
    expect(JSON.parse(lines[1]!).error.kind).toBe('LogSerializationError')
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
