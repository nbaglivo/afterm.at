import { SpanStatusCode, trace } from '@opentelemetry/api'
import { type Fields, log, serializeError } from './log.ts'

export function reportError(
  event: string,
  err: unknown,
  fields?: Fields,
  level: 'warn' | 'error' = 'error',
): void {
  log[level](event, { ...fields, err })
  const span = trace.getActiveSpan()
  if (!span) return
  const { kind, message, stack } = serializeError(err)
  span.recordException({ name: kind, message, stack })
  span.setStatus({ code: SpanStatusCode.ERROR, message })
}

/** A copy of `err` whose message and stack are redacted, for code that records the error without our redaction. */
export function redactedError(err: unknown): Error {
  const { kind, message, stack } = serializeError(err)
  const copy = new Error(message)
  copy.name = kind
  copy.stack = stack
  return copy
}
