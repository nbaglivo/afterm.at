import { describe, expect, it } from 'vitest';
import { checkApprover, decodeState, encodeState } from './state.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';

describe('OAuth app state', () => {
  it('round-trips the kind and the user', () => {
    expect(decodeState(encodeState({ kind: 'create', user: alice }))).toEqual({ kind: 'create', user: alice });
  });

  it('round-trips a connect with and without its group', () => {
    const state = { kind: 'connect', user: alice, group: bob } as const;
    expect(decodeState(encodeState(state))).toEqual(state);
    expect(decodeState(encodeState({ kind: 'connect', user: alice }))).toEqual({ kind: 'connect', user: alice });
  });

  it.each(['groups', 'welcome-find', 'welcome-add'] as const)('keeps where a sign-in started: %s', (from) => {
    for (const kind of ['create', 'connect'] as const) {
      const state = { kind, user: alice, group: bob, from };
      expect(decodeState(encodeState(state))).toEqual(state);
    }
  });

  it('reads home as groups', () => {
    const raw = JSON.stringify({ kind: 'connect', user: alice, group: bob, from: 'home' });
    expect(decodeState(raw)).toEqual({ kind: 'connect', user: alice, group: bob, from: 'groups' });
  });

  it('drops an unknown place', () => {
    for (const kind of ['create', 'connect']) {
      const raw = JSON.stringify({ kind, user: alice, group: bob, from: 'https://evil.example' });
      expect(decodeState(raw)).toEqual({ kind, user: alice, group: bob });
    }
  });

  it('keeps setup on a connect only, and only when true', () => {
    const state = { kind: 'connect', user: alice, group: bob, setup: true } as const;
    expect(decodeState(encodeState(state))).toEqual(state);
    expect(decodeState(JSON.stringify({ ...state, setup: 'yes' }))).toEqual({ kind: 'connect', user: alice, group: bob });
    expect(decodeState(JSON.stringify({ ...state, kind: 'create' }))).toEqual({ kind: 'create', user: alice, group: bob });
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
