import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleQuery, suggestHandles } from './handles.ts';

const URL_ALIC = 'https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead?q=alic&limit=6';

afterEach(() => vi.unstubAllGlobals());

function answer(body: unknown, status = 200) {
  const fetch = vi.fn(async (_input: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('handleQuery', () => {
  it('trims and drops a leading @', () => {
    expect(handleQuery('  @alice ')).toBe('alice');
  });

  it('needs at least two characters', () => {
    expect(handleQuery('a')).toBeNull();
    expect(handleQuery('@a')).toBeNull();
    expect(handleQuery('   ')).toBeNull();
    expect(handleQuery('al')).toBe('al');
  });
});

describe('suggestHandles', () => {
  it("asks bluesky's public typeahead and keeps what a row needs", async () => {
    const fetch = answer({
      actors: [
        { did: 'did:plc:a', handle: 'alice.bsky.social', displayName: 'Alice', avatar: 'https://cdn.test/a.jpg', labels: [] },
        { did: 'did:plc:b', handle: 'alice.eurosky.social' }
      ]
    });
    expect(await suggestHandles('alic')).toEqual([
      { did: 'did:plc:a', handle: 'alice.bsky.social', displayName: 'Alice', avatar: 'https://cdn.test/a.jpg' },
      { did: 'did:plc:b', handle: 'alice.eurosky.social', displayName: undefined, avatar: undefined }
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0]).toBe(URL_ALIC);
  });

  it('encodes the query', async () => {
    const fetch = answer({ actors: [] });
    await suggestHandles('a b');
    expect(String(fetch.mock.calls[0]![0])).toContain('q=a%20b&limit=6');
  });

  it('skips entries without a did or handle', async () => {
    answer({ actors: [{ did: 'did:plc:a' }, { handle: 'x.test' }, null, { did: 'did:plc:c', handle: 'c.test' }] });
    expect((await suggestHandles('alic')).map((s) => s.handle)).toEqual(['c.test']);
  });

  it('gives no suggestions when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    expect(await suggestHandles('alic')).toEqual([]);
  });

  it('gives no suggestions on an error status', async () => {
    answer({ error: 'RateLimitExceeded' }, 500);
    expect(await suggestHandles('alic')).toEqual([]);
  });

  it('gives no suggestions when the answer has no actors', async () => {
    answer({ nope: true });
    expect(await suggestHandles('alic')).toEqual([]);
  });

  it('gives no suggestions when aborted', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_: string, init?: RequestInit) =>
          new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
      )
    );
    const controller = new AbortController();
    const pending = suggestHandles('alic', controller.signal);
    controller.abort();
    expect(await pending).toEqual([]);
  });
});
