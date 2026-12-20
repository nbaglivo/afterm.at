import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createdGroup, readSignIn, welcomeAdded } from './connect.ts';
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

describe('createdGroup', () => {
  const CREATED = 'afterm.createdGroup';
  const ski = { did: 'did:plc:ski', displayName: 'Ski trip' };

  it('keeps the group created in this tab, for the place it was started from', () => {
    expect(createdGroup.get('groups')).toBeNull();
    createdGroup.set(ski, 'groups');
    expect(createdGroup.get('groups')).toEqual(ski);
    expect(createdGroup.get('welcome-add')).toBeNull();
    expect(createdGroup.get()).toBeNull();
    createdGroup.set(ski);
    expect(createdGroup.get()).toEqual(ski);
    expect(createdGroup.get('groups')).toBeNull();
  });

  it('forgets it, or only the group named', () => {
    createdGroup.set(ski, 'groups');
    createdGroup.clear('did:plc:film');
    expect(createdGroup.get('groups')).toEqual(ski);
    createdGroup.clear(ski.did);
    expect(createdGroup.get('groups')).toBeNull();
    createdGroup.set(ski);
    createdGroup.clear();
    expect(createdGroup.get()).toBeNull();
  });

  it.each([
    ['connected', true],
    ['group', true],
    ['connected', false]
  ])('forgets it when a sign-in this tab started comes back for it: %s %s', (key, started) => {
    createdGroup.set(ski, 'groups');
    if (started) sessionStorage.setItem('afterm.connecting', ski.did);
    readSignIn(`?${key}=${ski.did}`);
    expect(createdGroup.get('groups')).toEqual(started ? null : ski);
  });

  it.each(['{', 'null', '1', '"did:plc:ski"', '{"did":"did:plc:ski"}', '{"did":2,"name":"Ski"}', '{"did":"did:plc:ski","name":"Ski","from":"x"}'])(
    'reads junk as nothing: %s',
    (junk) => {
      sessionStorage.setItem(CREATED, junk);
      for (const from of [undefined, 'groups', 'welcome-add'] as const) expect(createdGroup.get(from)).toBeNull();
      createdGroup.clear('did:plc:ski');
    }
  );

  it('has nothing without storage', () => {
    vi.stubGlobal('sessionStorage', undefined);
    createdGroup.set(ski);
    createdGroup.clear();
    expect(createdGroup.get()).toBeNull();
  });
});
