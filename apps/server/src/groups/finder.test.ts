import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupFinder, parseGroupInput, type Identity } from './finder.ts';
import { StorageError } from '../storage/errors.ts';

describe('parseGroupInput', () => {
  it('normalises a handle', () => {
    expect(parseGroupInput(' @Flatmates.Groups.Example.com ')).toEqual(['flatmates.groups.example.com']);
  });
  it('keeps a did', () => {
    expect(parseGroupInput('did:plc:abc')).toEqual(['did:plc:abc']);
  });
  it('takes handles from a link path, then its hostname', () => {
    expect(parseGroupInput('https://zeens.example/g/flatmates.groups.example.com/?x=1')).toEqual([
      'flatmates.groups.example.com',
      'zeens.example'
    ]);
  });
  it('takes a did from a link path, then its hostname', () => {
    expect(parseGroupInput('https://group.example/profile/did:plc:abc')).toEqual(['did:plc:abc', 'group.example']);
  });
  it('drops IP addresses, bare or in a link', () => {
    expect(parseGroupInput('127.0.0.1')).toEqual([]);
    expect(parseGroupInput('http://127.0.0.1/g')).toEqual([]);
    expect(parseGroupInput('https://10.0.0.5:8080/profile/did:plc:abc')).toEqual(['did:plc:abc']);
  });
  it('returns nothing for text that is no group', () => {
    expect(parseGroupInput('')).toEqual([]);
    expect(parseGroupInput('not a handle')).toEqual([]);
  });
});

const did = 'did:plc:group0000000000000000000';
const identity: Identity = { did, handle: 'flatmates.groups.example.com', pds: 'https://pds.test' };
const declarationUrl =
  'https://pds.test/xrpc/com.atproto.repo.getRecord?' +
  new URLSearchParams({ repo: did, collection: 'org.atgrp.declaration', rkey: 'self' });
const aboutUrl =
  'https://pds.test/xrpc/com.atproto.space.getRecord?' +
  new URLSearchParams({
    space: `at:space/${did}/org.atgrp.meta/self`,
    repo: did,
    collection: 'org.atgrp.about',
    rkey: 'self'
  });
const describeUrl = 'https://pds.test/xrpc/com.atproto.server.describeServer';

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const fakeFetch = (routes: Record<string, Response>) =>
  (async (input: RequestInfo | URL) => {
    const res = routes[String(input)];
    if (!res) throw new Error(`unexpected fetch ${String(input)}`);
    return res.clone();
  }) as typeof fetch;
const resolveWith = (known: Record<string, Identity>) => async (id: string) => {
  const found = known[id];
  if (!found) throw new Error('unresolvable');
  return found;
};

describe('GroupFinder', () => {
  afterEach(() => vi.useRealTimers());

  it('gives up on the whole lookup after 8 s', async () => {
    vi.useFakeTimers();
    const finder = new GroupFinder({
      resolve: resolveWith({ [identity.handle!]: identity }),
      fetch: (() => new Promise<Response>(() => {})) as typeof fetch
    });
    const lookup = finder.lookup(identity.handle!);
    const outcome = lookup.then(
      () => 'answered',
      (e: unknown) => e
    );
    await vi.advanceTimersByTimeAsync(7999);
    expect(await Promise.race([outcome, Promise.resolve('pending')])).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    const error = await outcome;
    expect(error).toBeInstanceOf(StorageError);
    expect(error).toMatchObject({ status: 502, error: 'UpstreamFailure' });
  });

  it('finds a group with a public about record', async () => {
    const finder = new GroupFinder({
      resolve: resolveWith({ [identity.handle!]: identity }),
      fetch: fakeFetch({
        [declarationUrl]: reply(200, { value: {} }),
        [aboutUrl]: reply(200, { value: { displayName: 'Flatmates', avatar: { ref: { $link: 'bafy' } } } })
      })
    });
    expect(await finder.lookup('flatmates.groups.example.com')).toEqual({
      did,
      handle: identity.handle,
      host: 'pds.test',
      displayName: 'Flatmates',
      avatar: `https://pds.test/xrpc/com.atproto.sync.getBlob?${new URLSearchParams({ did, cid: 'bafy' })}`,
      isGroup: true
    });
  });

  it('still finds a group whose meta is private', async () => {
    const finder = new GroupFinder({
      resolve: resolveWith({ [identity.handle!]: identity }),
      fetch: fakeFetch({ [declarationUrl]: reply(200, { value: {} }), [aboutUrl]: reply(401, { error: 'Unauthorized' }) })
    });
    const found = await finder.lookup(identity.handle!);
    expect(found).toEqual({ did, handle: identity.handle, host: 'pds.test', isGroup: true });
  });

  it('marks an account without a declaration as not a group', async () => {
    const finder = new GroupFinder({
      resolve: resolveWith({ [identity.handle!]: identity }),
      fetch: fakeFetch({ [declarationUrl]: reply(400, { error: 'RecordNotFound' }), [aboutUrl]: reply(401) })
    });
    expect((await finder.lookup(identity.handle!))?.isGroup).toBe(false);
  });

  it('tries the next candidate when one does not resolve', async () => {
    const finder = new GroupFinder({
      resolve: resolveWith({ [did]: identity }),
      fetch: fakeFetch({ [declarationUrl]: reply(200), [aboutUrl]: reply(401) })
    });
    expect((await finder.lookup(`https://zeens.example/g/${did}`))?.did).toBe(did);
  });

  it('returns null when none resolves', async () => {
    const finder = new GroupFinder({ resolve: resolveWith({}), fetch: fakeFetch({}) });
    expect(await finder.lookup('nobody.example.com')).toBeNull();
  });

  it('throws UpstreamFailure when the host does not answer', async () => {
    const finder = new GroupFinder({
      resolve: resolveWith({ [identity.handle!]: identity }),
      fetch: (async () => {
        throw new TypeError('fetch failed');
      }) as typeof fetch
    });
    await expect(finder.lookup(identity.handle!)).rejects.toMatchObject({
      status: 502,
      error: 'UpstreamFailure'
    });
    await expect(finder.lookup(identity.handle!)).rejects.toBeInstanceOf(StorageError);
  });

  it('hostServiceDid reads describeServer at the group PDS', async () => {
    const finder = new GroupFinder({
      resolve: resolveWith({ [did]: identity }),
      fetch: fakeFetch({ [describeUrl]: reply(200, { did: 'did:web:groups.example.com' }) })
    });
    expect(await finder.hostServiceDid(did)).toBe('did:web:groups.example.com');
  });

  it('throws UpstreamFailure when the group does not resolve for its host', async () => {
    const finder = new GroupFinder({ resolve: resolveWith({}), fetch: fakeFetch({}) });
    await expect(finder.hostServiceDid(did)).rejects.toMatchObject({ status: 502, error: 'UpstreamFailure' });
  });
});
