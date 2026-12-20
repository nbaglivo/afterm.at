import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { welcomeAdded } from './connect.ts';
import { memoryStorage } from './test-util.ts';

const KEY = 'afterm.welcomeAdded';

beforeEach(() => void memoryStorage('sessionStorage'));
afterEach(() => void vi.unstubAllGlobals());

describe('welcomeAdded', () => {
  it('keeps groups added in this tab', () => {
    expect(welcomeAdded.list()).toEqual([]);
    welcomeAdded.add('did:plc:film', 'find');
    welcomeAdded.add('did:plc:ski', 'add');
    welcomeAdded.add('did:plc:film', 'find');
    expect(welcomeAdded.list()).toEqual([
      { did: 'did:plc:film', step: 'find' },
      { did: 'did:plc:ski', step: 'add' }
    ]);
    welcomeAdded.clear();
    expect(welcomeAdded.list()).toEqual([]);
  });

  it.each(['{', 'null', '{"did":"did:plc:film"}', '"did:plc:film"', '[null,1,{"did":"did:plc:film"},{"did":2,"step":"add"}]'])(
    'reads junk as nothing: %s',
    (junk) => {
      sessionStorage.setItem(KEY, junk);
      expect(welcomeAdded.list()).toEqual([]);
    }
  );

  it('has nothing without storage', () => {
    vi.stubGlobal('sessionStorage', undefined);
    welcomeAdded.add('did:plc:film', 'find');
    welcomeAdded.clear();
    expect(welcomeAdded.list()).toEqual([]);
  });
});
