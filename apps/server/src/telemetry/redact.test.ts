import { describe, expect, it } from 'vitest'
import { markSensitive, redact, withSensitiveScope } from './redact.ts'

describe('redact', () => {
  it('masks jwts, bearer and dpop tokens', () => {
    const out = redact('auth Bearer abc.def.ghi and eyJhbGciOi.eyJzdWIi.sig and DPoP xyz123')
    expect(out).not.toContain('abc.def.ghi')
    expect(out).not.toContain('eyJ')
    expect(out).not.toContain('xyz123')
  })

  it('masks bearer and dpop case-insensitively', () => {
    const out = redact('bearer xyz and dpop xyz and BEARER xyz')
    expect(out).not.toContain('xyz')
  })

  it('keeps dids and short ids', () => {
    const text = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa at://did:plc:x/at.afterm.expense/3lbqz2abcde22'
    expect(redact(text)).toBe(text)
  })

  it('masks long opaque runs but not bafy cids', () => {
    const long = 'a'.repeat(40)
    expect(redact(`k ${long}`)).toBe('k [token]')
    const cid = `bafy${'a'.repeat(50)}`
    expect(redact(cid)).toBe(cid)
  })

  it('masks sensitive values in scope', () => {
    withSensitiveScope(() => {
      markSensitive('Dinner at Luigi', 4250)
      expect(redact('rejected {"title":"Dinner at Luigi","amount":4250}')).toBe(
        'rejected {"title":"[redacted]","amount":[redacted]}',
      )
    })
  })

  it('redacts longer overlapping values fully', () => {
    withSensitiveScope(() => {
      markSensitive('Dinner', 'Dinner at Luigi')
      expect(redact('Dinner at Luigi')).toBe('[redacted]')
    })
  })

  it("scopes don't leak", async () => {
    let open!: () => void
    const gate = new Promise<void>((resolve) => {
      open = resolve
    })
    const a = withSensitiveScope(async () => {
      markSensitive('secret-a')
      await gate
      return redact('secret-a secret-b')
    })
    const b = withSensitiveScope(async () => {
      markSensitive('secret-b')
      open()
      await Promise.resolve()
      return redact('secret-a secret-b')
    })
    expect(await Promise.all([a, b])).toEqual(['[redacted] secret-b', 'secret-a [redacted]'])
  })

  it('outside a scope markSensitive is a no-op', () => {
    markSensitive('lonely')
    expect(redact('lonely')).toBe('lonely')
  })
})
