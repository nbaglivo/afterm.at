import { SpanStatusCode, trace } from '@opentelemetry/api'
import { type Fields, log } from './log.ts'
import { redact } from './redact.ts'

export function reportError(
  event: string,
  err: unknown,
  fields?: Fields,
  level: 'warn' | 'error' = 'error',
): void {
  log[level](event, { ...fields, err })
  const span = trace.getActiveSpan()
  if (!span) return
  const isError = err instanceof Error
  const message = redact(isError ? err.message : String(err))
  span.recordException({
    name: isError ? err.name : typeof err,
    message,
    stack: isError && err.stack ? redact(err.stack) : undefined,
  })
  span.setStatus({ code: SpanStatusCode.ERROR, message })
}
