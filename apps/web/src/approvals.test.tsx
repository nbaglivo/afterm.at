import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Invite } from './api.ts';
import { App } from './App.tsx';
import { ApprovalsProvider, type Outcome, useApprovals } from './approvals.tsx';
import { createdGroup } from './created-group.ts';
import { memoryStorage, mockApi } from './test-util.ts';

const film = 'did:plc:film00000000000000000000';
const trip = 'did:plc:trip00000000000000000000';
const path = (group: string) => `/api/groups/${encodeURIComponent(group)}/connect`;
const HOST = 'https://host.test/approve';

type Approvals = ReturnType<typeof useApprovals>;
let approvals: Approvals;
function Probe() {
  approvals = useApprovals();
  return null;
}
// In the app, the approvals are read where the pages are: in place of two of them here.
vi.mock('./Home.tsx', () => ({ Home: () => <Probe /> }));
vi.mock('./ManageGroups.tsx', () => ({ ManageGroups: () => <Probe /> }));

/** The browser's other side: what a tab was asked, in order. */
let log: string[] = [];
let blocked = false;
type FakeTab = { opener: unknown; closed: boolean; close: () => void; location: { replace: (url: string) => void } };
let tabs: FakeTab[] = [];
const open = vi.fn((url: string, ..._rest: unknown[]) => {
  log.push(`open ${url}`);
  if (blocked) return null;
  const tab: FakeTab = {
    opener: window,
    closed: false,
    close: () => {
      tab.closed = true;
      log.push('close');
    },
    location: { replace: (to) => void log.push(`replace ${to} opener=${String(tab.opener)}`) }
  };
  tabs.push(tab);
  return tab;
});

class FakeChannel {
  static all = new Set<FakeChannel>();
  onmessage: ((e: { data: unknown }) => void) | null = null;
  readonly name: string;
  constructor(name: string) {
    this.name = name;
    FakeChannel.all.add(this);
  }
  postMessage(data: unknown) {
    for (const c of FakeChannel.all) if (c !== this && c.name === this.name) c.onmessage?.({ data });
  }
  close() {
    FakeChannel.all.delete(this);
  }
}
const tell = (outcome: Outcome | unknown) => act(async () => new FakeChannel('afterm.groups').postMessage(outcome));
const focus = () => act(async () => void window.dispatchEvent(new Event('focus')));

/** What /api/groups lists as connected. */
let connected: string[] = [];
const names: Record<string, string> = { [film]: 'Film club', [trip]: 'Trip' };
const list = () => ({
  json: { groups: [film, trip].map((did) => ({ did, displayName: names[did], connected: connected.includes(did) })) }
});
const serve = (routes: Parameters<typeof mockApi>[0] = {}) =>
  mockApi({
    'GET /api/groups': list,
    [`POST ${path(film)}`]: { json: { url: HOST } },
    [`POST ${path(trip)}`]: { json: { url: HOST } },
    'POST /api/groups': { json: { group: trip, url: HOST } },
    ...routes
  });
const start = () =>
  render(
    <ApprovalsProvider>
      <Probe />
    </ApprovalsProvider>
  );
const connect = (group: string, opts?: Parameters<Approvals['connect']>[1]) => act(async () => approvals.connect(group, opts));
const create = async () => {
  let did = '';
  await act(async () => {
    did = await approvals.create('Trip', 'trip', 'groups');
  });
  return did;
};
/** Answers one request only when told to. */
function held() {
  let answer!: (json: unknown, status?: number) => void;
  const response = new Promise<Response>((resolve) => {
    answer = (json, status = 200) => resolve(new Response(JSON.stringify(json), { status }));
  });
  return { response, answer: (json: unknown, status?: number) => act(async () => answer(json, status)) };
}
/** Holds the first request to `key`; the others are answered as before. */
function hold(key: string) {
  const { response, answer } = held();
  const rest = globalThis.fetch as unknown as (input: string, init?: RequestInit) => Promise<Response>;
  let waiting = true;
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    if (!waiting || `${init?.method ?? 'GET'} ${input}` !== key) return rest(input, init);
    waiting = false;
    return response;
  });
  return answer;
}

beforeEach(() => {
  memoryStorage();
  memoryStorage('sessionStorage');
  log = [];
  tabs = [];
  blocked = false;
  connected = [];
  open.mockClear();
  FakeChannel.all.clear();
  vi.stubGlobal('open', open);
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const notReady = { kind: 'failed', problem: 'GroupNotReady' };

describe('opening', () => {
  it('opens the tab before asking the server', () => {
    const calls = serve();
    start();
    act(() => {
      approvals.connect(film, { host: 'host.test:8080' });
      expect(log).toEqual(['open /connecting?host=host.test%3A8080']);
      expect(open.mock.calls[0]).toEqual(['/connecting?host=host.test%3A8080', '_blank']);
    });
    expect(approvals.of(film)).toEqual({ kind: 'opening' });
    expect(calls.map((c) => c.key)).toEqual([`POST ${path(film)}`]);
    act(() => void approvals.create('Trip', 'trip', 'new'));
    expect(log.at(-1)).toBe('open /connecting');
  });

  it('cuts the link before the tab goes to the host', async () => {
    serve();
    start();
    await connect(film);
    expect(log).toEqual(['open /connecting', `replace ${HOST} opener=null`]);
    expect(approvals.of(film)).toEqual({ kind: 'waiting' });
  });

  it('closes the tab when the request fails', async () => {
    const calls = serve({
      [`POST ${path(film)}`]: { status: 502, json: { error: 'UpstreamFailure' } },
      'POST /api/groups': { status: 400, json: { error: 'HandleTaken' } }
    });
    start();
    await connect(film);
    expect(tabs[0]!.closed).toBe(true);
    expect(approvals.of(film)).toMatchObject({ kind: 'error', error: { error: 'UpstreamFailure' } });
    await act(async () => {
      await expect(approvals.create('Trip', 'trip', 'groups')).rejects.toMatchObject({ error: 'HandleTaken' });
    });
    expect(tabs[1]!.closed).toBe(true);
    expect(approvals.of(trip)).toBeUndefined();
    expect(createdGroup.list()).toEqual([]);
    await focus();
    expect(calls.some((c) => c.key === 'GET /api/groups')).toBe(false);
  });

  it('says the tab is blocked, keeping no address', async () => {
    blocked = true;
    serve();
    start();
    await connect(film);
    expect(approvals.of(film)).toEqual({ kind: 'waiting', blocked: true });
    await create();
    expect(approvals.of(trip)).toEqual({ kind: 'waiting', blocked: true });
  });

  it('says the tab is blocked when it was closed before it left', async () => {
    serve();
    start();
    act(() => approvals.connect(film));
    tabs[0]!.closed = true;
    await waitFor(() => expect(approvals.of(film)).toEqual({ kind: 'waiting', blocked: true }));
    expect(log).toEqual(['open /connecting']);
  });

  describe('an invite accepted again, as when the first answer was lost', () => {
    const invite: Invite = { group: { did: film }, createdAt: '2026-12-20T00:00:00Z', uri: 'at://invite' };
    const key = `POST /api/invites/${encodeURIComponent(film)}/accept`;
    const refused = { status: 400, json: { error: 'InviteUsed' } };

    it.each([
      ['Try again', () => approvals.connect(film)],
      ['Cancel and Accept', () => (approvals.cancel(film), approvals.accept(invite))]
    ])('goes on to sign in when refused: %s', async (_name, again) => {
      const calls = serve({ [key]: refused });
      start();
      await act(async () => approvals.accept(invite));
      expect(approvals.of(film)).toMatchObject({ kind: 'error', error: { error: 'InviteUsed' } });
      expect(calls.map((c) => c.key)).toEqual([key]);
      await act(async () => void again());
      expect(approvals.of(film)).toEqual({ kind: 'waiting' });
      expect(calls.map((c) => c.key)).toEqual([key, key, `POST ${path(film)}`]);
      expect(tabs.map((t) => t.closed)).toEqual([true, false]);
    });

    it.each([
      [401, 'AuthRequired'],
      [403, 'Forbidden'],
      [404, 'NotFound'],
      [409, 'NotAdmitted']
    ])('doesn’t sign in when the refusal is not about the invite: %s', async (status, error) => {
      const calls = serve({ [key]: { status, json: { error } }, [`POST ${path(film)}`]: { json: { url: HOST } } });
      start();
      await act(async () => approvals.accept(invite));
      await connect(film);
      expect(approvals.of(film)).toMatchObject({ kind: 'error', error: { error } });
      expect(calls.map((c) => c.key)).toEqual([key, key]);
      expect(tabs.map((t) => t.closed)).toEqual([true, true]);
    });

    it('tells why it was refused when signing in fails too', async () => {
      serve({ [key]: refused, [`POST ${path(film)}`]: { status: 500, json: { error: 'InternalError' } } });
      start();
      await act(async () => approvals.accept(invite));
      await connect(film);
      expect(approvals.of(film)).toMatchObject({ kind: 'error', error: { error: 'InviteUsed' } });
      expect(tabs.map((t) => t.closed)).toEqual([true, true]);
    });
  });

  it('accepts an invite, and after that only signs in again', async () => {
    const invite: Invite = { group: { did: film }, createdAt: '2026-12-20T00:00:00Z', uri: 'at://invite' };
    const key = `POST /api/invites/${encodeURIComponent(film)}/accept`;
    let fails = true;
    const calls = serve({
      [key]: () => (fails ? { status: 502, json: { error: 'UpstreamFailure' } } : { json: { url: HOST } })
    });
    start();
    await act(async () => approvals.accept(invite));
    expect(approvals.of(film)).toMatchObject({ kind: 'error' });
    fails = false;
    await connect(film);
    expect(approvals.of(film)).toEqual({ kind: 'waiting' });
    await connect(film);
    expect(calls).toEqual([
      { key, body: { invite: 'at://invite' } },
      { key, body: { invite: 'at://invite' } },
      { key: `POST ${path(film)}`, body: {} }
    ]);
  });
});

describe('outcomes', () => {
  it('connects only once the server says so', async () => {
    serve();
    start();
    await connect(film);
    await tell({ group: film });
    expect(approvals.of(film)).toEqual({ kind: 'waiting' });
    expect(approvals.revision).toBe(0);
    connected = [film];
    await tell({ group: film });
    expect(approvals.of(film)).toMatchObject({ kind: 'connected', group: { did: film, displayName: 'Film club' } });
    expect(approvals.revision).toBe(1);
  });

  it('ignores groups it isn’t tracking', async () => {
    const calls = serve();
    connected = [film, trip];
    start();
    await tell({ group: film });
    await tell({ group: film, problem: 'GroupSignIn' });
    expect(approvals.of(film)).toBeUndefined();
    expect(calls).toEqual([]);
    await connect(film);
    await tell({ group: film, problem: 'SomethingElse' });
    await tell('nonsense');
    await tell(null);
    expect(approvals.of(film)).toEqual({ kind: 'waiting' });
  });

  it('follows two groups at once', async () => {
    serve();
    start();
    await connect(film);
    await connect(trip);
    connected = [film];
    await tell({ group: film });
    expect(approvals.of(film)).toMatchObject({ kind: 'connected' });
    expect(approvals.of(trip)).toEqual({ kind: 'waiting' });
    await tell({ group: trip, problem: 'NotAMember' });
    expect(approvals.of(film)).toMatchObject({ kind: 'connected' });
    expect(approvals.of(trip)).toEqual({ kind: 'failed', problem: 'NotAMember' });
  });

  it('a later problem replaces connected', async () => {
    const calls = serve();
    start();
    await create();
    connected = [trip];
    await focus();
    expect(approvals.of(trip)).toMatchObject({ kind: 'connected' });
    expect(createdGroup.list()).toEqual([]);
    await tell({ group: trip, problem: 'GroupNotReady' });
    expect(approvals.of(trip)).toEqual(notReady);
    // Still there to finish after a reload.
    expect(createdGroup.get('groups')?.did).toBe(trip);
    // The server lists it, as the person did approve, but that doesn't say its setup is done.
    await focus();
    expect(approvals.of(trip)).toEqual(notReady);
    await connect(trip);
    expect(calls.at(-1)).toEqual({ key: `POST ${path(trip)}`, body: { setup: true } });
    await tell({ group: trip });
    expect(approvals.of(trip)).toMatchObject({ kind: 'connected' });
    expect(createdGroup.list()).toEqual([]);
  });

  it('checks when the page is shown again', async () => {
    const calls = serve();
    start();
    await focus();
    expect(calls).toEqual([]);
    await connect(film);
    await focus();
    expect(approvals.of(film)).toEqual({ kind: 'waiting' });
    connected = [film];
    const before = calls.length;
    await focus();
    expect(calls.length).toBe(before + 1);
    expect(approvals.of(film)).toMatchObject({ kind: 'connected' });
    await focus();
    expect(calls.length).toBe(before + 1);
  });

  it('checks when the page is visible again', async () => {
    serve();
    start();
    await connect(film);
    connected = [film];
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(approvals.of(film)).toMatchObject({ kind: 'connected' });
  });

  it('checks once more when shown again during a check', async () => {
    const calls = serve();
    start();
    await connect(film);
    const answer = hold('GET /api/groups');
    await focus();
    connected = [film];
    await focus();
    await focus();
    expect(approvals.of(film)).toEqual({ kind: 'waiting' });
    // What the first check heard was from before the approval.
    await answer({ groups: [{ did: film, connected: false }] });
    expect(approvals.of(film)).toMatchObject({ kind: 'connected' });
    expect(calls.filter((c) => c.key === 'GET /api/groups')).toHaveLength(1);
  });

  it('works without BroadcastChannel', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    serve();
    start();
    await connect(film);
    connected = [film];
    await focus();
    expect(approvals.of(film)).toMatchObject({ kind: 'connected' });
  });
});

describe('a new group', () => {
  it('tries a new group again with setup', async () => {
    const calls = serve();
    start();
    expect(await create()).toBe(trip);
    expect(approvals.of(trip)).toEqual({ kind: 'waiting' });
    expect(createdGroup.get('groups')).toMatchObject({ did: trip, displayName: 'Trip' });
    await connect(trip);
    await tell({ group: trip, problem: 'GroupNotReady' });
    await connect(trip);
    cleanup();
    start();
    expect(approvals.of(trip)).toEqual(notReady);
    await connect(trip);
    const posts = calls.filter((c) => c.key.startsWith('POST'));
    expect(posts).toEqual([
      { key: 'POST /api/groups', body: { name: 'Trip', handle: 'trip' } },
      ...Array.from({ length: 3 }, () => ({ key: `POST ${path(trip)}`, body: { setup: true } }))
    ]);
  });

  it('stays unready when the person comes back before approving it again', async () => {
    const calls = serve();
    start();
    await create();
    await tell({ group: trip, problem: 'GroupNotReady' });
    // The server kept the session, though the setup failed.
    connected = [trip];
    await connect(trip);
    await focus();
    expect(approvals.of(trip)).toEqual({ kind: 'waiting' });
    act(() => approvals.cancel(trip));
    await focus();
    expect(approvals.of(trip)).toEqual(notReady);
    await connect(trip);
    expect(calls.at(-1)).toEqual({ key: `POST ${path(trip)}`, body: { setup: true } });
    await tell({ group: trip });
    expect(approvals.of(trip)).toMatchObject({ kind: 'connected' });
    expect(createdGroup.list()).toEqual([]);
  });

  it('stays unready after a reload', async () => {
    const calls = serve();
    start();
    await create();
    await tell({ group: trip, problem: 'GroupNotReady' });
    connected = [trip];
    cleanup();
    start();
    await focus();
    expect(approvals.of(trip)).toEqual(notReady);
    await connect(trip);
    expect(calls.at(-1)).toEqual({ key: `POST ${path(trip)}`, body: { setup: true } });
    await tell({ group: trip });
    expect(approvals.of(trip)).toMatchObject({ kind: 'connected' });
  });

  describe('and a second one', () => {
    /** Creates Trip, then Film club, in the same place. */
    const both = async (between = async () => {}) => {
      const made = [trip, film];
      const calls = serve({ 'POST /api/groups': () => ({ json: { group: made.shift(), url: HOST } }) });
      start();
      await create();
      await between();
      await act(async () => void (await approvals.create('Film club', 'film', 'groups')));
      return calls;
    };

    it('cancelling the first keeps its setup', async () => {
      const calls = await both();
      act(() => approvals.cancel(trip));
      expect(approvals.of(trip)).toEqual(notReady);
      await connect(trip);
      expect(calls.at(-1)).toEqual({ key: `POST ${path(trip)}`, body: { setup: true } });
      expect(createdGroup.get('groups')?.did).toBe(film);
    });

    it('a late problem with the first keeps both', async () => {
      await both(async () => {
        connected = [trip];
        await focus();
        expect(approvals.of(trip)).toMatchObject({ kind: 'connected' });
      });
      await tell({ group: trip, problem: 'GroupNotReady' });
      expect(createdGroup.list().map((g) => g.did)).toEqual([trip, film]);
      expect(createdGroup.get('groups')?.did).toBe(film);
      expect(createdGroup.get('new')).toBeNull();
    });

    it('both are tracked after a reload', async () => {
      const calls = await both();
      cleanup();
      start();
      for (const group of [trip, film]) {
        expect(approvals.of(group)).toEqual(notReady);
        await connect(group);
        expect(calls.at(-1)).toEqual({ key: `POST ${path(group)}`, body: { setup: true } });
      }
      createdGroup.clear(film);
      expect(createdGroup.get('groups')?.did).toBe(trip);
    });
  });

  it('a created group without a url is not ready', async () => {
    serve({ 'POST /api/groups': { json: { group: trip } } });
    start();
    expect(await create()).toBe(trip);
    expect(approvals.of(trip)).toEqual(notReady);
    expect(tabs[0]!.closed).toBe(true);
  });

  it('is connected after a reload, if it was approved meanwhile', async () => {
    serve();
    createdGroup.set({ did: trip, displayName: 'Trip' }, 'welcome');
    connected = [trip];
    start();
    await waitFor(() => expect(approvals.of(trip)).toMatchObject({ kind: 'connected' }));
    expect(createdGroup.list()).toEqual([]);
  });

  it('offers Try again for a group stored by the version before', () => {
    sessionStorage.setItem('afterm.createdGroup', JSON.stringify({ did: trip, name: 'Trip', from: 'groups' }));
    serve();
    start();
    expect(createdGroup.get('groups')).toMatchObject({ did: trip, displayName: 'Trip' });
    expect(approvals.of(trip)).toEqual({ kind: 'failed', problem: 'GroupNotReady' });
  });

  it('is remembered without storage, until the page is loaded again', () => {
    const none = () => {
      throw new Error('No storage');
    };
    vi.stubGlobal('sessionStorage', { getItem: none, setItem: none, removeItem: none });
    createdGroup.set({ did: trip, displayName: 'Trip' }, 'new');
    expect(createdGroup.get('new')?.did).toBe(trip);
    expect(createdGroup.get('groups')).toBeNull();
    createdGroup.clear(film);
    expect(createdGroup.find(trip)?.did).toBe(trip);
    createdGroup.clear(trip);
    expect(createdGroup.list()).toEqual([]);
  });
});

describe('stopping', () => {
  it('cancelling stops waiting', async () => {
    serve();
    start();
    await connect(film);
    act(() => approvals.cancel(film));
    expect(approvals.of(film)).toBeUndefined();
    connected = [film];
    await tell({ group: film });
    expect(approvals.of(film)).toBeUndefined();

    await create();
    act(() => approvals.cancel(trip));
    expect(approvals.of(trip)).toEqual(notReady);
    // Approved after all.
    connected = [trip];
    await tell({ group: trip });
    expect(approvals.of(trip)).toMatchObject({ kind: 'connected' });
  });

  it('lets go of a new group that is no longer kept', async () => {
    serve();
    start();
    await create();
    createdGroup.clear(trip);
    act(() => approvals.cancel(trip));
    expect(approvals.of(trip)).toBeUndefined();
  });

  it('cancelling while the server is asked closes the tab', async () => {
    serve();
    start();
    const answer = hold(`POST ${path(film)}`);
    await connect(film);
    act(() => approvals.cancel(film));
    await answer({ url: HOST });
    expect(tabs[0]!.closed).toBe(true);
    expect(approvals.of(film)).toBeUndefined();
  });

  it('only the last try counts', async () => {
    serve();
    start();
    const answer = hold(`POST ${path(film)}`);
    await connect(film);
    await connect(film);
    expect(approvals.of(film)).toEqual({ kind: 'waiting' });
    await answer({ error: 'UpstreamFailure' }, 502);
    expect(approvals.of(film)).toEqual({ kind: 'waiting' });
    expect(tabs.map((t) => t.closed)).toEqual([true, false]);
  });

  it.each([
    ['Cancel', () => approvals.cancel(film), undefined],
    ['Open again', () => approvals.connect(film), { kind: 'waiting' }]
  ])('a check started before %s doesn’t count', async (_name, press, after) => {
    serve();
    start();
    await connect(film);
    const answer = hold('GET /api/groups');
    await focus();
    await act(async () => press());
    await answer({ groups: [{ did: film, connected: true }] });
    expect(approvals.of(film)).toEqual(after);
  });

  it('a check started before a problem doesn’t count', async () => {
    serve();
    start();
    await connect(film);
    const answer = hold('GET /api/groups');
    await tell({ group: film });
    await tell({ group: film, problem: 'NotAMember' });
    await answer({ groups: [{ did: film, connected: true }] });
    expect(approvals.of(film)).toEqual({ kind: 'failed', problem: 'NotAMember' });
  });
});

describe('in the app', () => {
  const app = (routes: Parameters<typeof mockApi>[0] = {}) =>
    serve({
      'GET /api/me': { json: { did: 'did:plc:alice', handle: 'alice.test' } },
      'POST /api/logout': { json: { ok: true } },
      ...routes
    });

  it('keeps what it knows when the page changes', async () => {
    app();
    render(<App />);
    await screen.findByRole('link', { name: 'Manage groups' });
    await connect(film);
    await tell({ group: film, problem: 'GroupSignIn' });
    fireEvent.click(screen.getByRole('link', { name: 'Manage groups' }));
    expect(window.location.pathname).toBe('/groups');
    expect(approvals.of(film)).toEqual({ kind: 'failed', problem: 'GroupSignIn' });
  });

  it('forgets everything on sign-out', async () => {
    app();
    render(<App />);
    await screen.findByRole('button', { name: 'Sign out' });
    await create();
    await connect(film);
    expect(createdGroup.list()).toHaveLength(1);
    // Still being created when the person signs out: the next one must not find it.
    const answerCreate = hold('POST /api/groups');
    let pending!: Promise<string>;
    act(() => void (pending = approvals.create('Late', 'late', 'groups')));
    const answerConnect = hold(`POST ${path(film)}`);
    await connect(film);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('button', { name: /sign in/i });
    expect(createdGroup.list()).toEqual([]);
    expect(FakeChannel.all.size).toBe(0);
    await answerCreate({ group: trip, url: HOST });
    await answerConnect({ url: HOST });
    await pending;
    expect(createdGroup.list()).toEqual([]);
    expect(tabs.slice(-2).map((t) => t.closed)).toEqual([true, true]);
  });

  it('forgets everything when the session is over', async () => {
    createdGroup.set({ did: trip, displayName: 'Trip' }, 'groups');
    app({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
    render(<App />);
    await screen.findByRole('button', { name: /sign in/i });
    expect(createdGroup.list()).toEqual([]);
  });
});
