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

  it('state from before the change still decodes', () => {
    const old = [
      { kind: 'connect', user: alice, group: bob, from: 'home' },
      { kind: 'connect', user: alice, group: bob, from: 'welcome-add', setup: true },
      { kind: 'create', user: alice, group: bob, from: 'groups' },
      { kind: 'create', user: alice },
      { kind: 'connect', user: alice }
    ];
    expect(old.map((s) => decodeState(JSON.stringify(s)))).toEqual([
      { kind: 'connect', user: alice, group: bob },
      { kind: 'connect', user: alice, group: bob, setup: true },
      { kind: 'create', user: alice, group: bob },
      { kind: 'create', user: alice },
      { kind: 'connect', user: alice }
    ]);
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
