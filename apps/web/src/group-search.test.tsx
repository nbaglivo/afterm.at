import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGroupSearch } from './group-search.ts';
import { mockApi } from './test-util.ts';

const film = { did: 'did:plc:film', displayName: 'Film club', host: 'groups.grain.social' };

const SEARCH = 'GET /api/group-search';
const CHOOSE = 'PUT /api/group-search';
const FOUND = 'GET /api/found-groups';

const search = (state: string) => ({ json: { search: state } });
const found = (groups: object[], incomplete = false, state = 'on') => ({ json: { search: state, groups, incomplete } });
const failure = { status: 500, json: { error: 'InternalError' } };
const offer = { kind: 'offer', saving: false, error: null };

/** Lets every answer already given arrive. */
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const keys = (calls: { key: string }[]) => calls.map((c) => c.key);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useGroupSearch', () => {
  it('asks no host before the yes is saved', async () => {
    const calls = mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([film], true) });
    const { result } = renderHook(() => useGroupSearch());
    expect(result.current.view).toEqual({ kind: 'loading' });
    await settle();
    expect(result.current.view).toEqual(offer);
    expect(result.current.asked).toBe(false);
    expect(keys(calls)).toEqual([SEARCH]);

    act(() => result.current.start());
    expect(result.current.view).toEqual({ ...offer, saving: true });
    expect(result.current.asked).toBe(true);
    expect(calls.slice(1)).toEqual([{ key: CHOOSE, body: { on: true } }]);
    await waitFor(() => expect(result.current.view).toEqual({ kind: 'done', groups: [film], incomplete: true }));
    expect(keys(calls)).toEqual([SEARCH, CHOOSE, FOUND]);
  });

  it('offers again when turned off', async () => {
    const calls = mockApi({ [SEARCH]: search('off') });
    const first = renderHook(() => useGroupSearch());
    await settle();
    expect(first.result.current.view).toEqual(offer);
    expect(keys(calls)).toEqual([SEARCH]);
    first.unmount();

    mockApi({ [SEARCH]: search('on'), [FOUND]: found([], false, 'off') });
    const { result } = renderHook(() => useGroupSearch());
    await settle();
    expect(result.current.view).toEqual(offer);
  });

  it('searches on load when already on', async () => {
    const calls = mockApi({ [SEARCH]: search('on'), [FOUND]: found([]) });
    const { result } = renderHook(() => useGroupSearch(), { wrapper: StrictMode });
    await waitFor(() => expect(result.current.view).toEqual({ kind: 'done', groups: [], incomplete: false }));
    expect(result.current.asked).toBe(false);
    expect(keys(calls).filter((k) => k === FOUND)).toHaveLength(1);
    expect(keys(calls)).not.toContain(CHOOSE);
  });

  it.each([
    ['there is no directory', search('unavailable')],
    ['the choice does not load', failure]
  ])('is unavailable when %s', async (_, answer) => {
    const calls = mockApi({ [SEARCH]: answer });
    const { result } = renderHook(() => useGroupSearch());
    await settle();
    expect(result.current.view).toEqual({ kind: 'unavailable' });
    expect(keys(calls)).toEqual([SEARCH]);
  });

  it('keeps the offer when saving fails', async () => {
    const calls = mockApi({ [SEARCH]: search('ask'), [CHOOSE]: failure });
    const { result } = renderHook(() => useGroupSearch());
    await settle();
    act(() => result.current.start());
    await settle();
    expect(result.current.view).toMatchObject({ kind: 'offer', saving: false, error: { error: 'InternalError' } });
    expect(keys(calls)).not.toContain(FOUND);
  });

  it('tells a failed search and tries again', async () => {
    let fail = true;
    const calls = mockApi({ [SEARCH]: search('on'), [FOUND]: () => (fail ? failure : found([film])) });
    const { result } = renderHook(() => useGroupSearch());
    await settle();
    expect(result.current.view).toMatchObject({ kind: 'failed', error: { error: 'InternalError' } });
    fail = false;
    act(() => result.current.retry());
    expect(result.current.view).toEqual({ kind: 'searching' });
    await settle();
    expect(result.current.view).toEqual({ kind: 'done', groups: [film], incomplete: false });
    expect(keys(calls)).toEqual([SEARCH, FOUND, FOUND]);
  });

  it('drops answers after it is gone', async () => {
    const calls = mockApi({ [SEARCH]: search('on'), [CHOOSE]: search('on'), [FOUND]: found([film]) });
    const loading = renderHook(() => useGroupSearch());
    loading.unmount();
    await settle();
    expect(keys(calls)).toEqual([SEARCH]);

    const asking = mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([film]) });
    const saving = renderHook(() => useGroupSearch());
    await settle();
    act(() => saving.result.current.start());
    saving.unmount();
    await settle();
    expect(keys(asking)).toEqual([SEARCH, CHOOSE]);
  });
});
