import { describe, expect, it } from 'vitest';
import { checkApprover, decodeState, encodeState } from './state.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';

describe('OAuth app state', () => {
  it('round-trips the kind and the user', () => {
    expect(decodeState(encodeState({ kind: 'create', user: alice }))).toEqual({ kind: 'create', user: alice });
  });

  it('round-trips a connect with its group and origin, and drops an unknown origin', () => {
    const state = { kind: 'connect', user: alice, group: bob, from: 'home' } as const;
    expect(decodeState(encodeState(state))).toEqual(state);
    expect(decodeState(JSON.stringify({ ...state, from: 'elsewhere' }))).toEqual({ kind: 'connect', user: alice, group: bob });
    expect(decodeState(encodeState({ kind: 'connect', user: alice }))).toEqual({ kind: 'connect', user: alice });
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
