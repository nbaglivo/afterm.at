import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from './test-util.ts';

const film = 'did:plc:film00000000000000000000';
const CREATED = 'afterm.createdGroup';

// Each test loads the module afresh, as a page load does.
const load = async () => (await import('./created-group.ts')).createdGroup;

beforeEach(() => {
  vi.resetModules();
  memoryStorage('sessionStorage');
});
afterEach(() => vi.unstubAllGlobals());

describe('a group kept before groups were approved in a new tab', () => {
  it.each([
    [{ did: film, name: 'Film club', from: 'groups' }, 'groups'],
    [{ did: film, name: 'Film club', from: 'welcome-add' }, 'welcome'],
    [{ did: film, name: 'Film club' }, 'new']
  ] as const)('is read into the list: %o', async (old, place) => {
    sessionStorage.setItem(CREATED, JSON.stringify(old));
    const created = await load();
    expect(created.list()).toEqual([{ did: film, displayName: 'Film club', place, at: 0 }]);
    expect(created.get(place)).toMatchObject({ did: film, displayName: 'Film club' });
  });

  it('is kept in the new shape once read, and the next group goes after it', async () => {
    sessionStorage.setItem(CREATED, JSON.stringify({ did: film, name: 'Film club', from: 'groups' }));
    const created = await load();
    created.set({ did: 'did:plc:trip', displayName: 'Trip' }, 'groups');
    expect(created.list().map((g) => g.did)).toEqual([film, 'did:plc:trip']);
    expect(JSON.parse(sessionStorage.getItem(CREATED)!)).toHaveLength(2);
  });

  it.each([
    { did: film, name: 'Film club', from: 'elsewhere' },
    { did: film },
    { name: 'Film club' },
    'film'
  ])('drops what isn’t one: %o', async (old) => {
    sessionStorage.setItem(CREATED, JSON.stringify(old));
    expect((await load()).list()).toEqual([]);
  });
});
