import { describe, expect, it } from 'vitest';
import { checkApprover, decodeState, encodeState } from './state.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';

describe('OAuth app state', () => {
  it('round-trips the kind and the user', () => {
    expect(decodeState(encodeState({ kind: 'create', user: alice }))).toEqual({ kind: 'create', user: alice });
  });

  it('rejects malformed state', () => {
    expect(() => decodeState(undefined)).toThrow();
    expect(() => decodeState('{"kind":"evil"}')).toThrow();
    expect(() => decodeState('{"kind":"login"}')).toThrow();
  });
});

describe('checkApprover', () => {
  it('accepts a group session approved by the signed-in user', () => {
    expect(() => checkApprover(alice, alice)).not.toThrow();
  });

  it('refuses one approved by someone else or no one', () => {
    expect(() => checkApprover(alice, bob)).toThrow(/approved by another account/);
    expect(() => checkApprover(alice, undefined)).toThrow();
  });
});
