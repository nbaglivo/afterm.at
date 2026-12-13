import { trace } from '@opentelemetry/api'
import { redact } from './redact.ts'

export type Fields = Record<string, unknown>
type Level = 'info' | 'warn' | 'error' | 'fatal'
type LogFn = (event: string, fields?: Fields) => void
export type Logger = Record<Level, LogFn>

export function serializeError(err: unknown) {
  const isError = err instanceof Error
  return {
    kind: isError ? err.name : typeof err,
    message: redact(isError ? err.message : String(err)),
    stack: isError && err.stack ? redact(err.stack) : undefined,
  }
}

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function redactDeep(value: unknown, ancestors: Set<object>): unknown {
  if (typeof value === 'string') return redact(value)
  if (typeof value !== 'object' || value === null) return value
  if (value instanceof Error) return serializeError(value)
  if (ancestors.has(value)) return '[circular]'
  if (!Array.isArray(value) && !isPlainObject(value)) {
    const toJSON = (value as { toJSON?: unknown }).toJSON
    if (typeof toJSON !== 'function') return value
    return redactDeep(toJSON.call(value), ancestors)
  }
  ancestors.add(value)
  try {
    if (Array.isArray(value)) return value.map((item) => redactDeep(item, ancestors))
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactDeep(v, ancestors)]))
  } finally {
    ancestors.delete(value)
  }
}

export function createLogger(
  write: (line: string) => void = (line) => {
    process.stdout.write(`${line}\n`)
  },
): Logger {
  const emit = (level: Level, event: string, fields: Fields = {}) => {
    const time = new Date().toISOString()
    try {
      const { err, ...rest } = fields
      const entry: Fields = { time, level, event }
      for (const [key, value] of Object.entries(rest)) {
        entry[key] = redactDeep(value, new Set())
      }
      if ('err' in fields) entry.error = serializeError(err)
      const context = trace.getActiveSpan()?.spanContext()
      if (context) {
        entry.trace_id = context.traceId
        entry.span_id = context.spanId
      }
      write(JSON.stringify(entry))
    } catch {
      try {
        write(JSON.stringify({ time, level, event, error: { kind: 'LogSerializationError' } }))
      } catch {}
    }
  }
  return {
    info: (event, fields) => emit('info', event, fields),
    warn: (event, fields) => emit('warn', event, fields),
    error: (event, fields) => emit('error', event, fields),
    fatal: (event, fields) => emit('fatal', event, fields),
  }
}

export const log = createLogger()
