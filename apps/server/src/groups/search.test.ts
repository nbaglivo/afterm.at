import { context, trace } from '@opentelemetry/api';
import { isTracingSuppressed } from '@opentelemetry/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageError } from '../storage/errors.ts';
import { actorGroups } from '../storage/host.ts';
import { namesFor } from '../storage/names.ts';
import type { GroupInfo, PersonalSession } from '../storage/types.ts';
import { captureLogs, setupTestTelemetry } from '../telemetry/testing.test-util.ts';
import type { Identity } from './finder.ts';
import { type Found, GroupSearch } from './search.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const OWN = 'https://own.test';
const A = 'https://a.test';
const B = 'https://b.test';

const telemetry = setupTestTelemetry();
const session = (user = alice): PersonalSession => ({
  user,
  agent: { did: user, fetchHandler: () => Promise.reject(new Error('not used')) }
});
const never = <T>() => new Promise<T>(() => {});
const serviceDid = (origin: string) => `did:web:${new URL(origin).hostname}`;

type Opts = { signal: AbortSignal; max: number; bytes: { page: number; total: number } };

/** A `random` that leaves the hosts in the order listed. */
const asListed = () => 0.999;

/** Hosts by origin, each answering with its list; identities by group DID. */
function setup(input: {
  hosts?: string[] | null | Promise<string[] | null> | (() => string[] | Promise<string[]>);
  random?: () => number;
  lists?: Record<string, GroupInfo[] | ((opts: Opts) => Promise<GroupInfo[]>)>;
  /** Answers for every host, in place of `lists`. */
  list?: (hostDid: string) => Promise<GroupInfo[]>;
  identities?: Record<string, Partial<Identity> | (() => Promise<Identity>)>;
  describe?: (origin: string, signal: AbortSignal | null | undefined) => Response | Promise<Response>;
}) {
  const lists = input.lists ?? {};
  const described: string[] = [];
  const listed: { user: string; hostDid: string; opts: Opts }[] = [];
  const resolved: string[] = [];
  const search = new GroupSearch({
    directory: {
      hosts: async () => {
        if (typeof input.hosts === 'function') return input.hosts();
        return input.hosts === undefined ? Object.keys(lists) : input.hosts;
      }
    },
    random: input.random ?? asListed,
    list: async (p, hostDid, opts) => {
      listed.push({ user: p.user, hostDid, opts });
      if (input.list) return input.list(hostDid);
      const answer = Object.entries(lists).find(([origin]) => serviceDid(origin) === hostDid)?.[1] ?? [];
      return typeof answer === 'function' ? answer(opts) : answer;
    },
    resolve: async (did) => {
      resolved.push(did);
      const identity = input.identities?.[did];
      if (!identity) throw new Error(`cannot resolve ${did}`);
      return typeof identity === 'function' ? identity() : { did, pds: A, ...identity };
    },
    fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
      const { origin, pathname } = new URL(String(url));
      expect(pathname).toBe('/xrpc/com.atproto.server.describeServer');
      described.push(origin);
      return input.describe ? input.describe(origin, init?.signal) : Response.json({ did: serviceDid(origin) });
    }) as typeof fetch,
    ownHost: `${OWN}/`
  });
  return { search, described, listed, resolved };
}

/** Whether a promise has settled, without waiting for it. */
function watch(promise: Promise<Found>) {
  const state: { found?: Found } = {};
  void promise.then((found) => (state.found = found));
  return state;
}

/** Ends the fake timers, which the metric reader can't flush under. */
async function recorded() {
  vi.useRealTimers();
  return telemetry.metrics();
}

const byOutcome = (a: Record<string, unknown>, b: Record<string, unknown>) => (String(a.outcome) < String(b.outcome) ? -1 : 1);

async function outcomes() {
  const all = (await recorded()).flatMap((r) => r.scopeMetrics).flatMap((s) => s.metrics);
  const of = (name: string) =>
    all.filter((m) => m.descriptor.name === name).flatMap((m) => m.dataPoints as { attributes: Record<string, unknown> }[]);
  const requests = of('afterm.group_search.requests').map((p) => p.attributes);
  const seen = [...new Set(requests.map((a) => a.outcome))].sort();
  expect(of('afterm.group_search.duration').map((p) => p.attributes).sort(byOutcome)).toEqual(seen.map((outcome) => ({ outcome })));
  return Object.fromEntries(requests.map((a) => [a.host, a.outcome]));
}

beforeEach(async () => {
  await telemetry.reset();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('GroupSearch', () => {
  it('finds groups on every host but our own', async () => {
    const s = setup({
      lists: {
        [OWN]: [{ did: 'did:plc:own' }],
        [A]: [{ did: 'did:plc:g3', displayName: 'Zoo' }, { did: 'did:plc:g2', displayName: 'Flat' }],
        [B]: [{ did: 'did:plc:g1', displayName: 'Flat' }, { did: 'did:plc:g4', displayName: 'Alps' }]
      },
      identities: {
        'did:plc:g1': { pds: `${B}/`, handle: 'flat.b.test' },
        'did:plc:g2': {},
        'did:plc:g3': {},
        'did:plc:g4': { pds: B }
      }
    });
    expect(await s.search.find(session())).toEqual({
      groups: [
        { did: 'did:plc:g4', displayName: 'Alps', host: 'b.test' },
        { did: 'did:plc:g2', displayName: 'Flat', host: 'a.test' },
        { did: 'did:plc:g1', handle: 'flat.b.test', displayName: 'Flat', host: 'b.test' },
        { did: 'did:plc:g3', displayName: 'Zoo', host: 'a.test' }
      ],
      incomplete: false
    });
    expect(s.described).toEqual([A, B]);
    expect(s.listed.map((l) => [l.user, l.hostDid, l.opts.max, l.opts.bytes])).toEqual([
      [alice, 'did:web:a.test', 100, { page: 256 * 1024, total: 1024 * 1024 }],
      [alice, 'did:web:b.test', 100, { page: 256 * 1024, total: 1024 * 1024 }]
    ]);
    expect(await outcomes()).toEqual({ 'a.test': 'ok', 'b.test': 'ok' });
  });

  it('drops a group that lives on another host', async () => {
    const claim = [{ did: 'did:plc:g1', displayName: 'Trip' }];
    const identities = { 'did:plc:g1': { pds: A } };
    expect(await setup({ lists: { [B]: claim }, identities }).search.find(session())).toEqual({ groups: [], incomplete: false });
    expect(await setup({ lists: { [A]: claim, [B]: claim }, identities }).search.find(session())).toEqual({
      groups: [{ did: 'did:plc:g1', displayName: 'Trip', host: 'a.test' }],
      incomplete: false
    });
  });

  it('shows a group without a name or a valid handle', async () => {
    const s = setup({ lists: { [A]: [{ did: 'did:plc:g1', handle: 'claimed.test' }] }, identities: { 'did:plc:g1': {} } });
    expect((await s.search.find(session())).groups).toEqual([{ did: 'did:plc:g1', host: 'a.test' }]);
  });

  it('cuts long names', async () => {
    const family = '👨‍👩‍👧';
    const s = setup({
      lists: { [A]: [{ did: 'did:plc:g1', displayName: family.repeat(80) }, { did: 'did:plc:g2', displayName: '  \n' }] },
      identities: { 'did:plc:g1': {}, 'did:plc:g2': {} }
    });
    const { groups } = await s.search.find(session());
    expect(groups.find((g) => g.did === 'did:plc:g1')!.displayName).toBe(family.repeat(64));
    expect(groups.find((g) => g.did === 'did:plc:g2')).toEqual({ did: 'did:plc:g2', host: 'a.test' });
  });

  it('limits the size of a name, not only its graphemes', async () => {
    const s = setup({
      lists: {
        [A]: [
          { did: 'did:plc:g1', displayName: `a${'\u0301'.repeat(1_000_000)}` },
          // One grapheme of 1 + 2n code units, so the cut falls inside a pair.
          { did: 'did:plc:g2', displayName: `b${'\u{E0100}'.repeat(1000)}` }
        ]
      },
      identities: { 'did:plc:g1': {}, 'did:plc:g2': {} }
    });
    const [accents, pairs] = (await s.search.find(session())).groups.map((g) => g.displayName!);
    expect(accents).toBe(`a${'\u0301'.repeat(999)}`);
    expect(pairs).toBe(`b${'\u{E0100}'.repeat(499)}`);
  });

  it('cleans names without breaking emoji or scripts', async () => {
    const names: Record<string, [string, string | undefined]> = {
      controls: ['Tr\u0000i\u001b\u009fp\n', 'Trip'],
      bidi: ['\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202eTrip\u2066\u2067\u2068\u2069', 'Trip'],
      family: ['👨\u200d👩\u200d👧 trip', '👨\u200d👩\u200d👧 trip'],
      persian: ['می\u200cخواهم', 'می\u200cخواهم'],
      zeroWidth: ['\u200b\u200c\u200d\u2060\ufeff', undefined],
      fillers: [' \u00ad\u034f\u115f\u2800\u3164\ufe0f\u{e0020} ', undefined],
      onlyBidi: ['\u202e\u2066', undefined],
      hiddenPastTheCut: [`${'\u200b'.repeat(64)}Trip`, undefined]
    };
    const s = setup({
      lists: { [A]: Object.entries(names).map(([key, [displayName]]) => ({ did: `did:plc:${key}`, displayName })) },
      identities: Object.fromEntries(Object.keys(names).map((key) => [`did:plc:${key}`, { handle: `${key}.a.test` }]))
    });
    const { groups } = await s.search.find(session());
    expect(Object.fromEntries(groups.map((g) => [g.did, g.displayName]))).toEqual(
      Object.fromEntries(Object.entries(names).map(([key, [, shown]]) => [`did:plc:${key}`, shown]))
    );
    expect(groups.find((g) => g.did === 'did:plc:zeroWidth')).toEqual({ did: 'did:plc:zeroWidth', handle: 'zeroWidth.a.test', host: 'a.test' });
  });

  it('lets hosts take turns', async () => {
    const C = 'https://c.test';
    const named = (...names: string[]) => names.map((name) => ({ did: `did:plc:${name}`, displayName: name }));
    const lists = { [A]: named('a4', 'a1', 'a3', 'a2'), [B]: named('b2', 'b1'), [C]: named('Aardvark') };
    const identities = Object.fromEntries(
      Object.entries(lists).flatMap(([pds, groups]) => groups.map((g) => [g.did, { pds }]))
    );
    const { groups } = await setup({ lists, identities }).search.find(session());
    expect(groups.map((g) => g.displayName)).toEqual(['a1', 'Aardvark', 'b1', 'a2', 'b2', 'a3', 'a4']);
  });

  it('skips a host that does not serve the method', async () => {
    const refuse = (status: number) => () => Promise.reject(new StorageError(status, 'MethodNotImplemented'));
    const s = setup({
      lists: { [A]: refuse(501), [B]: refuse(404), 'https://c.test': [] },
      describe: (origin) =>
        origin === 'https://c.test' ? new Response('no', { status: 404 }) : Response.json({ did: serviceDid(origin) })
    });
    expect(await s.search.find(session())).toEqual({ groups: [], incomplete: false });
    expect(await outcomes()).toEqual({ 'a.test': 'unsupported', 'b.test': 'unsupported', 'c.test': 'unsupported' });
  });

  it('is incomplete when a host refuses', async () => {
    const s = setup({ lists: { [A]: () => Promise.reject(new StorageError(500, 'InternalServerError')) } });
    expect(await s.search.find(session())).toEqual({ groups: [], incomplete: true });
    expect(await outcomes()).toEqual({ 'a.test': 'error' });
  });

  it('counts a host past the size limits as an error', async () => {
    let pages = 0;
    const agent = {
      did: alice,
      fetchHandler: async () => Response.json({ cursor: String(++pages), groups: [{ did: 'did:plc:g1', displayName: 'a'.repeat(200 * 1024) }] })
    };
    const search = new GroupSearch({
      directory: { hosts: async () => [A] },
      list: (p, hostDid, opts) => actorGroups(namesFor('org.atgrp'), p, hostDid, opts),
      resolve: async (did) => ({ did, pds: A }),
      fetch: (async () => Response.json({ did: serviceDid(A) })) as typeof fetch,
      ownHost: OWN
    });
    expect(await search.find({ user: alice, agent })).toEqual({ groups: [], incomplete: true });
    expect(pages).toBe(6);
    expect(await outcomes()).toEqual({ 'a.test': 'error' });
  });

  it('keeps the rest when a host hangs', async () => {
    const s = setup({
      lists: { [A]: [{ did: 'did:plc:g1' }], [B]: () => never() },
      identities: { 'did:plc:g1': {} }
    });
    const state = watch(s.search.find(session()));
    await vi.advanceTimersByTimeAsync(4999);
    expect(state.found).toBeUndefined();
    const { signal } = s.listed.find((l) => l.hostDid === 'did:web:b.test')!.opts;
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(state.found).toEqual({ groups: [{ did: 'did:plc:g1', host: 'a.test' }], incomplete: true });
    expect(signal.aborted).toBe(true);
    expect(await outcomes()).toEqual({ 'a.test': 'ok', 'b.test': 'timeout' });
  });

  it('gives a host 5 s for its whole turn, not for each step', async () => {
    const later = <T>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));
    let describeSignal: AbortSignal | null | undefined;
    const s = setup({
      lists: { [A]: () => later(3000, [{ did: 'did:plc:g1' }]) },
      identities: { 'did:plc:g1': {} },
      describe: (origin, signal) => {
        describeSignal = signal;
        return later(3000, Response.json({ did: serviceDid(origin) }));
      }
    });
    const state = watch(s.search.find(session()));
    await vi.advanceTimersByTimeAsync(5000);
    expect(state.found).toEqual({ groups: [], incomplete: true });
    expect(describeSignal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.resolved).toEqual([]);
  });

  it('keeps groups already checked when a host runs out of time', async () => {
    let answer!: (identity: Identity) => void;
    const s = setup({
      lists: { [A]: [{ did: 'did:plc:g1' }, { did: 'did:plc:g2' }] },
      identities: { 'did:plc:g1': {}, 'did:plc:g2': () => new Promise((resolve) => (answer = resolve)) }
    });
    const state = watch(s.search.find(session()));
    await vi.advanceTimersByTimeAsync(5000);
    const kept = { groups: [{ did: 'did:plc:g1', host: 'a.test' }], incomplete: true };
    expect(state.found).toEqual(kept);
    answer({ did: 'did:plc:g2', pds: A });
    await vi.advanceTimersByTimeAsync(0);
    expect(state.found).toEqual(kept);
    expect(await outcomes()).toEqual({ 'a.test': 'timeout' });
  });

  it('drops a group that does not resolve, and is incomplete', async () => {
    const s = setup({
      lists: { [A]: [{ did: 'did:plc:gone' }, { did: 'did:plc:g1' }] },
      identities: { 'did:plc:g1': {} }
    });
    expect(await s.search.find(session())).toEqual({ groups: [{ did: 'did:plc:g1', host: 'a.test' }], incomplete: true });
  });

  it('checks 6 groups of a host at a time', async () => {
    const dids = Array.from({ length: 20 }, (_, i) => `did:plc:g${i}`);
    let running = 0;
    let most = 0;
    const slow = (did: string) => async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 100));
      running--;
      return { did, pds: A };
    };
    const s = setup({
      lists: { [A]: dids.map((did) => ({ did })) },
      identities: Object.fromEntries(dids.map((did) => [did, slow(did)]))
    });
    const state = watch(s.search.find(session()));
    await vi.advanceTimersByTimeAsync(400);
    expect(state.found?.groups).toHaveLength(20);
    expect(most).toBe(6);
  });

  it('asks 6 hosts at a time and stops at 15 s', async () => {
    let running = 0;
    let most = 0;
    const s = setup({
      hosts: Array.from({ length: 30 }, (_, i) => `https://h${i}.test`),
      describe: (_, signal) => {
        most = Math.max(most, ++running);
        signal!.addEventListener('abort', () => running--);
        return never();
      }
    });
    const state = watch(s.search.find(session()));
    await vi.advanceTimersByTimeAsync(14_999);
    expect(state.found).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(state.found).toEqual({ groups: [], incomplete: true });
    expect(most).toBe(6);
    expect(running).toBe(0);
    expect(s.described).toHaveLength(18);
  });

  it('asks the hosts in random order', async () => {
    const hosts = ['https://1.test', 'https://2.test', 'https://3.test', 'https://4.test'];
    const draws = [0, 0.5, 0.99];
    const s = setup({ hosts, random: () => draws.shift()! });
    await s.search.find(session());
    // Each draw picks what goes last: 1 and 4 swap, then 2 and 3, then 3 stays.
    expect(s.described).toEqual(['https://4.test', 'https://3.test', 'https://2.test', 'https://1.test']);
    expect(hosts).toEqual(['https://1.test', 'https://2.test', 'https://3.test', 'https://4.test']);
  });

  it('asks an honest host on the second search when 18 listed first hang', async () => {
    const slow = Array.from({ length: 18 }, (_, i) => `https://h${i}.test`);
    const s = setup({
      hosts: [...slow, A],
      lists: { [A]: [{ did: 'did:plc:g1' }] },
      identities: { 'did:plc:g1': {} },
      describe: (origin) => (origin === A ? Response.json({ did: serviceDid(origin) }) : never())
    });
    const first = watch(s.search.find(session()));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(first.found).toEqual({ groups: [], incomplete: true });
    expect(s.described).not.toContain(A);
    s.search.forget(alice);
    const second = watch(s.search.find(session()));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(s.described).toContain(A);
    expect(second.found).toEqual({ groups: [{ did: 'did:plc:g1', host: 'a.test' }], incomplete: true });
  });

  /** One more search for alice, and the hosts it asked for a list, in order. */
  async function again(s: ReturnType<typeof setup>) {
    s.search.forget(alice);
    s.listed.length = 0;
    const state = watch(s.search.find(session()));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(state.found).toBeDefined();
    return s.listed.map((l) => l.hostDid);
  }
  const [a, b] = [serviceDid(A), serviceDid(B)];

  it('asks a host that timed out after the others, until it answers', async () => {
    let answer = (): Promise<GroupInfo[]> => never();
    const s = setup({ lists: { [A]: () => answer(), [B]: [] } });
    expect(await again(s)).toEqual([a, b]);
    expect(await again(s)).toEqual([b, a]);
    answer = () => Promise.reject(new StorageError(501, 'MethodNotImplemented'));
    expect(await again(s)).toEqual([b, a]);
    expect(await again(s)).toEqual([a, b]);
  });

  it('forgets that a host timed out once it leaves the list', async () => {
    let hosts = [A, B];
    const s = setup({ hosts: () => hosts, lists: { [A]: () => never(), [B]: [] } });
    expect(await again(s)).toEqual([a, b]);
    // Neither stays, so both are asked for their service DID again and the order shows.
    hosts = [];
    expect(await again(s)).toEqual([]);
    hosts = [A, B];
    expect(await again(s)).toEqual([a, b]);
  });

  it('asks a host for its service DID again after a failed list, but not after a timeout or a refusal', async () => {
    let list = (): Promise<GroupInfo[]> => never();
    let current = 'did:web:old.test';
    const asked: string[] = [];
    const s = setup({
      hosts: [A],
      describe: () => Response.json({ did: current }),
      list: (hostDid) => {
        asked.push(hostDid);
        return list();
      }
    });
    await again(s);
    list = () => Promise.reject(new StorageError(501, 'MethodNotImplemented'));
    await again(s);
    expect(s.described).toHaveLength(1);
    current = 'did:web:new.test';
    list = () => Promise.reject(new StorageError(400, 'InvalidRequest'));
    await again(s);
    list = async () => [];
    await again(s);
    await again(s);
    expect(asked).toEqual([...Array(3).fill('did:web:old.test'), 'did:web:new.test', 'did:web:new.test']);
    expect(s.described).toHaveLength(2);
  });

  it('forgets the service DID of a host that leaves the list', async () => {
    let hosts = [A, B];
    const s = setup({ hosts: () => hosts, lists: { [A]: [], [B]: [] } });
    await again(s);
    hosts = [B];
    await again(s);
    hosts = [A, B];
    await again(s);
    expect(s.described).toEqual([A, B, A]);
  });

  it('does not hold it against a host when the 15 s cut it off', async () => {
    let wait = 12_000;
    const s = setup({
      hosts: () => new Promise((resolve) => setTimeout(() => resolve([A, B]), wait)),
      lists: { [A]: () => never(), [B]: [] }
    });
    expect(await again(s)).toEqual([a, b]);
    wait = 0;
    expect(await again(s)).toEqual([a, b]);
  });

  it('asks at most 100 hosts, and is incomplete when there are more', async () => {
    const hosts = Array.from({ length: 101 }, (_, i) => `https://h${i}.test`);
    const most = setup({ hosts: hosts.slice(1) });
    expect(await most.search.find(session())).toEqual({ groups: [], incomplete: false });
    expect(most.described).toHaveLength(100);
    const more = setup({ hosts });
    expect(await more.search.find(session())).toEqual({ groups: [], incomplete: true });
    expect(more.described).toHaveLength(100);
  });

  it('names 50 hosts in the metrics and counts the rest as other', async () => {
    const hosts = Array.from({ length: 60 }, (_, i) => `https://h${i}.test`);
    const s = setup({ hosts });
    await s.search.find(session());
    await s.search.find(session(bob));
    const points = (await recorded())
      .flatMap((r) => r.scopeMetrics)
      .flatMap((m) => m.metrics)
      .filter((m) => m.descriptor.name === 'afterm.group_search.requests')
      .flatMap((m) => m.dataPoints as { attributes: Record<string, unknown>; value: number }[]);
    expect(Object.fromEntries(points.map((p) => [p.attributes.host, p.value]))).toEqual({
      ...Object.fromEntries(hosts.slice(0, 50).map((h) => [new URL(h).hostname, 2])),
      other: 20
    });
  });

  it('counts the wait for the host list in the 15 s', async () => {
    const s = setup({ hosts: never() });
    const state = watch(s.search.find(session()));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(state.found).toEqual({ groups: [], incomplete: true });
  });

  it('ends a host turn early when the 15 s run out', async () => {
    const s = setup({
      hosts: new Promise((resolve) => setTimeout(() => resolve([A]), 12_000)),
      lists: { [A]: () => never() }
    });
    const state = watch(s.search.find(session()));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(state.found).toEqual({ groups: [], incomplete: true });
    expect(s.listed[0]!.opts.signal.aborted).toBe(true);
  });

  it('survives junk', async () => {
    const junk = (value: unknown) => async () => value as GroupInfo[];
    const s = setup({
      lists: {
        [A]: junk('groups'),
        [B]: junk([null, 42, {}, { did: 7 }, { did: 'trip.test' }, { did: 'did:plc:g1', displayName: { a: 1 } }]),
        'https://c.test': [],
        'https://d.test': [],
        'https://e.test': []
      },
      identities: { 'did:plc:g1': { pds: B }, 'trip.test': { pds: B } },
      describe: (origin) => {
        if (origin === 'https://c.test') return Response.json({});
        if (origin === 'https://d.test') return Response.json({ did: 'web:d.test' });
        if (origin === 'https://e.test') return new Response('<html>');
        return Response.json({ did: serviceDid(origin) });
      }
    });
    expect(await s.search.find(session())).toEqual({ groups: [{ did: 'did:plc:g1', host: 'b.test' }], incomplete: true });
    expect(await outcomes()).toEqual({
      'a.test': 'error',
      'b.test': 'ok',
      'c.test': 'error',
      'd.test': 'error',
      'e.test': 'error'
    });
  });

  it('is incomplete without a host list', async () => {
    expect(await setup({ hosts: null }).search.find(session())).toEqual({ groups: [], incomplete: true });
  });

  it('remembers for an hour, or 5 minutes when incomplete', async () => {
    const minutes = (n: number) => n * 60_000;
    for (const [list, keep, described] of [
      [async () => [], 60, 1],
      [() => Promise.reject(new Error('down')), 5, 2]
    ] as const) {
      const s = setup({ lists: { [A]: list } });
      const first = await s.search.find(session());
      await vi.advanceTimersByTimeAsync(minutes(keep) - 1);
      expect(await s.search.find(session())).toEqual(first);
      expect(s.listed).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      await s.search.find(session());
      expect(s.listed).toHaveLength(2);
      expect(s.described).toHaveLength(described);
    }
  });

  it('leaves no timer but the one that forgets the result', async () => {
    const s = setup({ lists: { [A]: [{ did: 'did:plc:g1' }], [B]: [] }, identities: { 'did:plc:g1': {} } });
    await s.search.find(session());
    expect(vi.getTimerCount()).toBe(1);
    s.search.forget(alice);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('shares one search between two calls', async () => {
    const s = setup({ lists: { [A]: [] } });
    const [x, y] = await Promise.all([s.search.find(session()), s.search.find(session())]);
    expect(x).toEqual(y);
    expect(s.listed).toHaveLength(1);
    await s.search.find(session(bob));
    expect(s.listed.map((l) => l.user)).toEqual([alice, bob]);
  });

  it('asks again after forget', async () => {
    const s = setup({ lists: { [A]: [] } });
    await s.search.find(session());
    s.search.forget(alice);
    await s.search.find(session());
    expect(s.listed).toHaveLength(2);
  });

  it('stops a running search on forget', async () => {
    const s = setup({
      hosts: [A, B, ...Array.from({ length: 10 }, (_, i) => `https://h${i}.test`)],
      lists: { [A]: [{ did: 'did:plc:g1' }], [B]: () => never() },
      identities: { 'did:plc:g1': {} },
      describe: (origin) => (origin === A || origin === B ? Response.json({ did: serviceDid(origin) }) : never())
    });
    const state = watch(s.search.find(session()));
    await vi.advanceTimersByTimeAsync(0);
    expect(s.resolved).toEqual(['did:plc:g1']);
    expect(s.described).toHaveLength(7);
    const { signal } = s.listed.find((l) => l.hostDid === 'did:web:b.test')!.opts;
    expect(signal.aborted).toBe(false);

    s.search.forget(alice);
    expect(signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(state.found).toEqual({ groups: [], incomplete: true });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(s.described).toHaveLength(7);
    expect(s.listed).toHaveLength(2);
    // Only the host that had answered: the others were cut off, not slow.
    expect(await outcomes()).toEqual({ 'a.test': 'ok' });
  });

  it('asks no host when forgotten while waiting for the list', async () => {
    let answer!: (hosts: string[]) => void;
    const s = setup({ hosts: new Promise((resolve) => (answer = resolve)), lists: { [A]: [] } });
    const found = s.search.find(session());
    s.search.forget(alice);
    expect(await found).toEqual({ groups: [], incomplete: true });
    answer([A]);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.described).toEqual([]);
  });

  it('does not remember a search that was forgotten while running', async () => {
    const finish: ((groups: GroupInfo[]) => void)[] = [];
    const s = setup({
      lists: { [A]: () => new Promise((resolve) => finish.push(resolve)) },
      identities: { 'did:plc:g1': {}, 'did:plc:g2': {} }
    });
    const old = s.search.find(session());
    await vi.advanceTimersByTimeAsync(0);
    s.search.forget(alice);
    const fresh = s.search.find(session());
    await vi.advanceTimersByTimeAsync(0);
    expect(finish).toHaveLength(2);
    // The forgotten search ends while its replacement runs: it must not touch the new entry.
    finish[0]!([{ did: 'did:plc:g1' }]);
    expect(await old).toEqual({ groups: [], incomplete: true });
    const joined = s.search.find(session());
    finish[1]!([{ did: 'did:plc:g2' }]);
    expect((await fresh).groups.map((g) => g.did)).toEqual(['did:plc:g2']);
    expect(await joined).toEqual(await fresh);
    expect(s.listed).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(1);

    s.search.forget(alice);
    const last = s.search.find(session());
    await vi.advanceTimersByTimeAsync(0);
    s.search.forget(alice);
    finish[2]!([]);
    await last;
    expect(vi.getTimerCount()).toBe(0);
    void s.search.find(session());
    await vi.advanceTimersByTimeAsync(0);
    expect(s.listed).toHaveLength(4);
    s.search.forget(alice);
    finish[3]!([]);
  });

  it('puts nothing personal in telemetry', async () => {
    const logs = captureLogs();
    const tracer = trace.getTracer('test');
    const traced = <T>(what: string, value: T): T => {
      tracer.startSpan(`GET https://plc.directory/${what}`, { attributes: { what } }).end();
      return value;
    };
    const secret = 'did:plc:secretgroup';
    const search = new GroupSearch({
      directory: { hosts: async () => traced('hosts', [A, B]) },
      list: async (p, hostDid) => {
        traced(p.user, null);
        if (hostDid === 'did:web:b.test') throw new StorageError(500, 'Oops', `${p.user} is in ${secret} Secret trip`);
        return [{ did: secret, displayName: 'Secret trip' }, { did: 'did:plc:secretgone' }];
      },
      resolve: async (did) => {
        await Promise.resolve();
        if (did !== secret) throw new Error(`cannot resolve ${did}`);
        return traced(did, { did, handle: 'secret.a.test', pds: A });
      },
      fetch: (async (url: string) => traced('describe', Response.json({ did: serviceDid(url) }))) as typeof fetch,
      ownHost: OWN
    });
    await tracer.startActiveSpan('request', async (span) => {
      const found = search.find(session());
      expect(isTracingSuppressed(context.active())).toBe(false);
      expect((await found).groups).toHaveLength(1);
      expect(isTracingSuppressed(context.active())).toBe(false);
      span.end();
    });
    expect(telemetry.spans().map((s) => s.name)).toEqual(['request']);
    const metrics = (await recorded()).flatMap((r) => r.scopeMetrics);
    expect(metrics.flatMap((m) => m.metrics).map((m) => m.descriptor.name)).toContain('afterm.group_search.requests');
    const span = telemetry.spans()[0]!;
    const text = JSON.stringify([metrics, span.attributes, span.events]) + logs.text();
    expect(text).not.toContain(alice);
    expect(text).not.toMatch(/secret/i);
    expect(logs.entries()).toEqual([]);
    logs.restore();
  });
});
