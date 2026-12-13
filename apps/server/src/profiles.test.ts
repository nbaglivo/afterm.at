import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAvatarLookup, createProfiles } from './profiles.ts';
import { captureLogs } from './telemetry/testing.test-util.ts';

const a = 'did:plc:aaaa';
const b = 'did:plc:bbbb';
const c = 'did:plc:cccc';
const ENDPOINT = 'https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles';

type Answer = (actors: string[]) => Response | Promise<Response>;

function fakeFetch(answer: Answer = (actors) => Response.json({ profiles: actors.map((did) => ({ did })) })) {
  const urls: URL[] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    urls.push(url);
    return answer(url.searchParams.getAll('actors'));
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, urls, calls: () => fetch.mock.calls.length };
}

afterEach(() => vi.restoreAllMocks());

describe('avatar lookup', () => {
  it('returns avatars for profiles that have one', async () => {
    const f = fakeFetch(() => Response.json({ profiles: [{ did: a, avatar: 'https://cdn.test/a.jpg' }, { did: b }] }));
    const avatars = createAvatarLookup({ fetch: f.fetch });
    expect(await avatars([a, b])).toEqual({ [a]: 'https://cdn.test/a.jpg' });
    expect(String(f.urls[0])).toBe(`${ENDPOINT}?actors=${encodeURIComponent(a)}&actors=${encodeURIComponent(b)}`);
  });

  it('splits into requests of 25', async () => {
    const f = fakeFetch();
    const dids = Array.from({ length: 30 }, (_, i) => `did:plc:${i}`);
    await createAvatarLookup({ fetch: f.fetch })(dids);
    expect(f.urls.map((u) => u.searchParams.getAll('actors').length)).toEqual([25, 5]);
  });

  it('caches hits and misses for ttl', async () => {
    let now = 1000;
    const f = fakeFetch((actors) => Response.json({ profiles: actors.map((did) => (did === a ? { did, avatar: 'x' } : { did })) }));
    const avatars = createAvatarLookup({ fetch: f.fetch, now: () => now });
    expect(await avatars([a, b])).toEqual({ [a]: 'x' });
    expect(await avatars([a, b])).toEqual({ [a]: 'x' });
    expect(f.calls()).toBe(1);
    now += 600001;
    await avatars([a, b]);
    expect(f.calls()).toBe(2);
  });

  it('caches dids the appview left out as having no avatar', async () => {
    const f = fakeFetch(() => Response.json({ profiles: [{ did: a, avatar: 'x' }] }));
    const avatars = createAvatarLookup({ fetch: f.fetch });
    await avatars([a, b]);
    expect(await avatars([a, b])).toEqual({ [a]: 'x' });
    expect(f.calls()).toBe(1);
  });

  it('only fetches dids not in cache', async () => {
    const f = fakeFetch();
    const avatars = createAvatarLookup({ fetch: f.fetch });
    await avatars([a]);
    await avatars([a, c]);
    expect(f.urls[1]!.searchParams.getAll('actors')).toEqual([c]);
  });

  it('returns what it has on failure and does not cache it', async () => {
    const logs = captureLogs();
    const f = fakeFetch(() => Promise.reject(new Error('down')));
    const avatars = createAvatarLookup({ fetch: f.fetch });
    expect(await avatars([a, b])).toEqual({});
    expect(logs.entries().filter((e) => e.event === 'profile.lookup')).toHaveLength(1);
    logs.restore();
    await avatars([a, b]);
    expect(f.calls()).toBe(2);
  });

  it('keeps the chunks that answered when another fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const dids = Array.from({ length: 26 }, (_, i) => `did:plc:${i}`);
    const f = fakeFetch((actors) =>
      actors.length === 1 ? Promise.reject(new Error('down')) : Response.json({ profiles: actors.map((did) => ({ did, avatar: `u-${did}` })) })
    );
    const got = await createAvatarLookup({ fetch: f.fetch })(dids);
    expect(Object.keys(got)).toHaveLength(25);
  });

  it('counts a non-ok or malformed response as a failure', async () => {
    const logs = captureLogs();
    const bad = [new Response('no', { status: 500 }), Response.json({ nope: 1 })];
    const f = fakeFetch(() => bad.shift()!);
    const avatars = createAvatarLookup({ fetch: f.fetch });
    expect(await avatars([a])).toEqual({});
    expect(await avatars([a])).toEqual({});
    expect(f.calls()).toBe(2);
    expect(logs.entries().filter((e) => e.event === 'profile.lookup')).toHaveLength(2);
    logs.restore();
  });

  it('gives up after timeoutMs', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const hanging = vi.fn(
      (_: unknown, init?: RequestInit) =>
        new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))
    );
    const avatars = createAvatarLookup({ fetch: hanging as unknown as typeof fetch, timeoutMs: 20 });
    expect(await avatars([a])).toEqual({});
  });

  it('makes no request for an empty list', async () => {
    const f = fakeFetch();
    expect(await createAvatarLookup({ fetch: f.fetch })([])).toEqual({});
    expect(f.calls()).toBe(0);
  });
});

describe('display names', () => {
  it('come from the same getProfiles answer as avatars', async () => {
    const f = fakeFetch(() =>
      Response.json({ profiles: [{ did: a, avatar: 'x', displayName: ' Alice ' }, { did: b, displayName: '' }, { did: c }] })
    );
    const { avatars, displayNames } = createProfiles({ fetch: f.fetch });
    expect(await displayNames([a, b, c])).toEqual({ [a]: 'Alice' });
    expect(await avatars([a, b, c])).toEqual({ [a]: 'x' });
    expect(f.calls()).toBe(1);
  });

  it('are empty when the lookup fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = fakeFetch(() => Promise.reject(new Error('down')));
    expect(await createProfiles({ fetch: f.fetch }).displayNames([a])).toEqual({});
  });
});
