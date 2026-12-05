import { describe, expect, it } from 'vitest';
import { signSession, verifySession } from './cookie.ts';

const secret = 'x'.repeat(32);
const did = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

describe('session cookie', () => {
  it('round-trips a DID', () => {
    expect(verifySession(signSession(did, secret, 1000), secret, 2000)).toBe(did);
  });

  it('rejects a tampered, foreign or expired cookie', () => {
    const value = signSession(did, secret, 1000);
    expect(verifySession(value.replace('aaaa', 'bbbb'), secret, 2000)).toBeNull();
    expect(verifySession(value, 'y'.repeat(32), 2000)).toBeNull();
    expect(verifySession(value, secret, 1000 + 31 * 24 * 3600 * 1000)).toBeNull();
    expect(verifySession(undefined, secret, 2000)).toBeNull();
    expect(verifySession('garbage', secret, 2000)).toBeNull();
  });
});
