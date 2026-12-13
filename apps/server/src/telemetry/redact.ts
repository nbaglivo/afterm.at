import { AsyncLocalStorage } from 'node:async_hooks'

const scope = new AsyncLocalStorage<Set<string>>()

const TOKEN_PATTERNS = [
  /eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*/g,
  /\b(?:Bearer|DPoP) \S+/gi,
  /(?<![A-Za-z0-9_-])(?!bafy)[A-Za-z0-9_-]{40,}/g,
]

export function withSensitiveScope<T>(fn: () => T): T {
  return scope.run(new Set(), fn)
}

export function markSensitive(...values: (string | number | undefined | null)[]): void {
  const set = scope.getStore()
  if (!set) return
  for (const value of values) {
    if (value === undefined || value === null) continue
    const text = String(value)
    if (text !== '') set.add(text)
  }
}

export function redact(text: string): string {
  let out = text
  for (const pattern of TOKEN_PATTERNS) out = out.replace(pattern, '[token]')
  const set = scope.getStore()
  if (set) {
    for (const value of [...set].sort((a, b) => b.length - a.length)) {
      out = out.replaceAll(value, '[redacted]')
    }
  }
  return out
}
