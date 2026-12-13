import { trace } from '@opentelemetry/api'
import { redact } from './redact.ts'

export type Fields = Record<string, unknown>
type Level = 'info' | 'warn' | 'error' | 'fatal'
type LogFn = (event: string, fields?: Fields) => void
export type Logger = Record<Level, LogFn>

function serializeError(err: unknown) {
  const isError = err instanceof Error
  return {
    kind: isError ? err.name : typeof err,
    message: redact(isError ? err.message : String(err)),
    stack: isError && err.stack ? redact(err.stack) : undefined,
  }
}

export function createLogger(
  write: (line: string) => void = (line) => {
    process.stdout.write(`${line}\n`)
  },
): Logger {
  const emit = (level: Level, event: string, fields: Fields = {}) => {
    const { err, ...rest } = fields
    const entry: Fields = { time: new Date().toISOString(), level, event }
    for (const [key, value] of Object.entries(rest)) {
      entry[key] = typeof value === 'string' ? redact(value) : value
    }
    if ('err' in fields) entry.error = serializeError(err)
    const context = trace.getActiveSpan()?.spanContext()
    if (context) {
      entry.trace_id = context.traceId
      entry.span_id = context.spanId
    }
    write(JSON.stringify(entry))
  }
  return {
    info: (event, fields) => emit('info', event, fields),
    warn: (event, fields) => emit('warn', event, fields),
    error: (event, fields) => emit('error', event, fields),
    fatal: (event, fields) => emit('fatal', event, fields),
  }
}

export const log = createLogger()
