import type { HistoryEntry } from '@afterm.at/shared';
import { describe, expect, it } from 'vitest';
import { ConsentRequired } from './errors.ts';
import { PdsHistory } from './history.ts';
import type { Agent } from './types.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const space = `at:space/${alice}/at.afterm.history/self`;
const entry = { $type: 'at.afterm.historyEntry', description: 'Dinner' } as unknown as HistoryEntry;

type Call = { nsid: string; params: Record<string, string>; body: any };
type Reply = { status?: number; json: unknown };

function fakeAgent(replies: Record<string, Reply>) {
  const calls: Call[] = [];
  const agent: Agent = {
    did: alice,
    async fetchHandler(pathname, init) {
      const url = new URL(pathname, 'https://pds.test');
      const nsid = url.pathname.replace('/xrpc/', '');
      calls.push({
        nsid,
        params: Object.fromEntries(url.searchParams),
        body: init?.body ? JSON.parse(String(init.body)) : undefined
      });
      const r = replies[nsid] ?? { json: {} };
      return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
    }
  };
  return { agent, calls };
}

const uri = `${space}/${alice}/at.afterm.historyEntry/k1`;

describe('history in a personal space', () => {
  it('put creates the space once, then writes the record into it', async () => {
    const { agent, calls } = fakeAgent({ 'com.atproto.space.putRecord': { json: { uri, cid: 'c' } } });
    const history = new PdsHistory();
    expect(await history.put({ agent, user: alice }, 'k1', entry)).toBe(uri);
    await history.put({ agent, user: alice }, 'k2', entry);
    expect(calls.map((c) => c.nsid)).toEqual([
      'com.atproto.space.createSpace',
      'com.atproto.space.putRecord',
      'com.atproto.space.putRecord'
    ]);
    expect(calls[0]!.body).toEqual({
      spaceType: 'at.afterm.history',
      skey: 'self',
      policy: { $type: 'com.atproto.personalspace.policy' }
    });
    expect(calls[1]!.body).toMatchObject({
      space,
      repo: alice,
      collection: 'at.afterm.historyEntry',
      rkey: 'k1',
      record: { $type: 'at.afterm.historyEntry' }
    });
  });

  it('put tolerates SpaceAlreadyExists', async () => {
    const { agent } = fakeAgent({
      'com.atproto.space.createSpace': { status: 400, json: { error: 'SpaceAlreadyExists' } },
      'com.atproto.space.putRecord': { json: { uri, cid: 'c' } }
    });
    expect(await new PdsHistory().put({ agent, user: alice }, 'k1', entry)).toBe(uri);
  });

  it('get makes sure the space exists, then reads the record from it', async () => {
    const { agent, calls } = fakeAgent({ 'com.atproto.space.getRecord': { json: { uri, cid: 'c', value: entry } } });
    expect(await new PdsHistory().get({ agent, user: alice }, 'k1')).toEqual(entry);
    expect(calls.map((c) => c.nsid)).toEqual(['com.atproto.space.createSpace', 'com.atproto.space.getRecord']);
    expect(calls[1]!.params).toEqual({ space, repo: alice, collection: 'at.afterm.historyEntry', rkey: 'k1' });
  });

  it('creates the space once per person across get and put', async () => {
    const { agent, calls } = fakeAgent({ 'com.atproto.space.putRecord': { json: { uri, cid: 'c' } } });
    const history = new PdsHistory();
    await history.get({ agent, user: alice }, 'k1');
    await history.put({ agent, user: alice }, 'k1', entry);
    await history.get({ agent, user: alice }, 'k1');
    expect(calls.map((c) => c.nsid)).toEqual([
      'com.atproto.space.createSpace',
      'com.atproto.space.getRecord',
      'com.atproto.space.putRecord',
      'com.atproto.space.getRecord'
    ]);
  });

  it('get fails when the space cannot be created', async () => {
    const { agent, calls } = fakeAgent({ 'com.atproto.space.createSpace': { status: 500, json: { error: 'InternalServerError' } } });
    await expect(new PdsHistory().get({ agent, user: alice }, 'k1')).rejects.toMatchObject({ status: 500 });
    expect(calls.map((c) => c.nsid)).toEqual(['com.atproto.space.createSpace']);
  });

  it('get returns null on RecordNotFound, a 404, and a space that does not exist yet', async () => {
    for (const reply of [
      { status: 400, json: { error: 'RecordNotFound' } },
      { status: 404, json: {} },
      { status: 400, json: { error: 'SpaceNotFound' } }
    ]) {
      const { agent } = fakeAgent({ 'com.atproto.space.getRecord': reply });
      expect(await new PdsHistory().get({ agent, user: alice }, 'k1')).toBeNull();
    }
  });

  it('a scope refusal becomes ConsentRequired, from get, put and createSpace (via get or put)', async () => {
    const refusal = { status: 403, json: { error: 'ScopeMissingError' } };
    const a = fakeAgent({ 'com.atproto.space.getRecord': refusal });
    await expect(new PdsHistory().get({ agent: a.agent, user: alice }, 'k')).rejects.toBeInstanceOf(ConsentRequired);
    const d = fakeAgent({ 'com.atproto.space.createSpace': refusal });
    await expect(new PdsHistory().get({ agent: d.agent, user: alice }, 'k')).rejects.toBeInstanceOf(ConsentRequired);
    const b = fakeAgent({ 'com.atproto.space.createSpace': refusal });
    await expect(new PdsHistory().put({ agent: b.agent, user: alice }, 'k', entry)).rejects.toMatchObject({
      status: 403,
      error: 'ConsentRequired'
    });
    const c = fakeAgent({ 'com.atproto.space.putRecord': refusal });
    await expect(new PdsHistory().put({ agent: c.agent, user: alice }, 'k', entry)).rejects.toBeInstanceOf(
      ConsentRequired
    );
  });

  describe('a PDS that never answers', () => {
    const silent = () => {
      const signals: (AbortSignal | undefined)[] = [];
      const agent: Agent = {
        did: alice,
        fetchHandler(_path, init) {
          signals.push(init?.signal ?? undefined);
          return new Promise(() => {});
        }
      };
      return { agent, signals };
    };

    it('get and put fail with UpstreamTimeout after the timeout, and abort the request', async () => {
      const { agent, signals } = silent();
      const history = new PdsHistory({ timeoutMs: 20 });
      await expect(history.get({ agent, user: alice }, 'k1')).rejects.toMatchObject({ status: 504, error: 'UpstreamTimeout' });
      await expect(history.put({ agent, user: alice }, 'k1', entry)).rejects.toMatchObject({ status: 504, error: 'UpstreamTimeout' });
      expect(signals.length).toBeGreaterThan(0);
      expect(signals.every((s) => s?.aborted)).toBe(true);
    });

    it('a timed-out createSpace is tried again on the next call', async () => {
      const { agent } = silent();
      const history = new PdsHistory({ timeoutMs: 20 });
      await expect(history.get({ agent, user: alice }, 'k1')).rejects.toMatchObject({ status: 504 });
      const { agent: ok, calls } = fakeAgent({ 'com.atproto.space.getRecord': { json: { value: entry } } });
      expect(await history.get({ agent: ok, user: alice }, 'k1')).toEqual(entry);
      expect(calls.map((c) => c.nsid)).toEqual(['com.atproto.space.createSpace', 'com.atproto.space.getRecord']);
    });
  });
});
