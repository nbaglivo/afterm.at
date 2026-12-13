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
