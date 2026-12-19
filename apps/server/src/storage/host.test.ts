import { describe, expect, it } from 'vitest';
import { actorGroups, HostStorage } from './host.ts';
import { namesFor } from './names.ts';
import type { Agent } from './types.ts';

const group = 'did:plc:group0000000000000000000';
const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const hostDid = 'did:web:host.test';
const ledger = `at:space/${group}/at.afterm.ledger/self`;
const members = `at:space/${group}/org.atgrp.members/self`;
const cid = 'bafyreidfayvfuwqa7qlnopdjiqrxzs6blmoeu4rujcjtnci5beludirz2a';

type Call = { method: string; nsid: string; params: Record<string, string>; body: any; headers: Headers };
type Reply = { status?: number; json: unknown };

function fakeAgent(did: string, replies: Record<string, Reply | ((c: Call) => Reply)> = {}) {
  const calls: Call[] = [];
  const agent: Agent = {
    did,
    async fetchHandler(pathname, init) {
      const url = new URL(pathname, 'https://pds.test');
      const call: Call = {
        method: init?.method ?? 'GET',
        nsid: url.pathname.replace('/xrpc/', ''),
        params: Object.fromEntries(url.searchParams),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
        headers: new Headers(init?.headers)
      };
      calls.push(call);
      const r = replies[call.nsid];
      const reply = typeof r === 'function' ? r(call) : (r ?? { json: {} });
      return new Response(JSON.stringify(reply.json), {
        status: reply.status ?? 200,
        headers: { 'content-type': 'application/json' }
      });
    }
  };
  return { agent, calls };
}

const host = { did: hostDid, handleDomain: '.groups.host.test' };
const storage = () => new HostStorage(namesFor('org.atgrp'), async () => host, () => '2026-12-05T10:00:00.000Z');

describe('HostStorage as the group', () => {
  it('sets the join policy to invite and creates no ledger space', async () => {
    const { agent, calls } = fakeAgent(group);
    await storage().setupGroup({ agent, group, user: alice });
    expect(calls.map((c) => c.nsid)).toEqual(['com.atproto.space.putRecord']);
    expect(calls[0]!.body).toEqual({
      space: `at:space/${group}/org.atgrp.meta/self`,
      repo: group,
      collection: 'org.atgrp.config',
      rkey: 'self',
      record: { $type: 'org.atgrp.config', joinPolicy: 'invite' }
    });
  });

  it('lists every ledger record across pages, with space URIs, skipping invalid ones', async () => {
    const expense = {
      $type: 'at.afterm.expense',
      title: 'Taxi',
      amount: 1000,
      currency: 'EUR',
      paidBy: alice,
      split: { $type: 'at.afterm.expense#equal', participants: [alice] },
      createdBy: alice,
      createdAt: '2026-12-05T10:00:00.000Z'
    };
    const { agent, calls } = fakeAgent(group, {
      'com.atproto.space.listRecords': (c) =>
        c.params.cursor
          ? { json: { records: [{ collection: 'at.afterm.expense', rkey: '3k2', cid, value: { bad: 1 } }] } }
          : {
              json: {
                cursor: 'next',
                records: [{ collection: 'at.afterm.expense', rkey: '3k1', cid, value: expense }]
              }
            }
    });
    const entries = await storage().listLedger({ agent, group, user: alice });
    expect(calls[0]!.params).toMatchObject({ space: ledger, repo: group });
    expect(entries).toEqual([{ uri: `${ledger}/${group}/at.afterm.expense/3k1`, cid, record: expense }]);
  });

  it('reads the caller membership from the members space, null when missing', async () => {
    const found = fakeAgent(group, {
      'com.atproto.space.getRecord': {
        json: { value: { $type: 'org.atgrp.membership', roles: ['admin', 'member'] } }
      }
    });
    expect(await storage().membership({ agent: found.agent, group, user: alice })).toEqual({
      did: alice,
      roles: ['admin', 'member']
    });
    expect(found.calls[0]!.params).toMatchObject({
      space: members,
      repo: group,
      collection: 'org.atgrp.membership',
      rkey: alice
    });
    const missing = fakeAgent(group, {
      'com.atproto.space.getRecord': { status: 400, json: { error: 'RecordNotFound' } }
    });
    expect(await storage().membership({ agent: missing.agent, group, user: alice })).toBeNull();
  });

  it('never counts a confirmation as membership', async () => {
    const { agent } = fakeAgent(group, {
      'com.atproto.space.listRecords': {
        json: {
          records: [
            { collection: 'org.atgrp.membership', rkey: alice, cid, value: { roles: ['admin'] } },
            { collection: 'org.atgrp.confirmation', rkey: 'self', cid, value: {} }
          ]
        }
      }
    });
    expect(await storage().members({ agent, group, user: alice })).toEqual([{ did: alice, roles: ['admin'] }]);
  });

  it('writes an invite into the invitee inbox as the group', async () => {
    const { agent, calls } = fakeAgent(group, {
      'com.atproto.space.createRecord': { json: { uri: 'at:space/x', cid } }
    });
    await storage().invite({ agent, group, user: alice }, bob, 'Join us');
    expect(calls[0]!.body).toEqual({
      space: `at:space/${bob}/org.atgrp.inbox/self`,
      repo: group,
      collection: 'org.atgrp.invite',
      record: { $type: 'org.atgrp.invite', createdAt: '2026-12-05T10:00:00.000Z', message: 'Join us' }
    });
  });

  it('turns host refusals into StorageErrors with the XRPC error name', async () => {
    const { agent } = fakeAgent(group, {
      'com.atproto.space.createRecord': { status: 403, json: { error: 'Forbidden', message: 'no invite' } }
    });
    await expect(storage().invite({ agent, group, user: bob }, alice)).rejects.toMatchObject({
      status: 403,
      error: 'Forbidden'
    });
  });
});

describe('HostStorage as the person', () => {
  it('accepts an invite with requestJoin only', async () => {
    const { agent, calls } = fakeAgent(bob, {
      'org.atgrp.requestJoin': { json: { status: 'admitted' } }
    });
    await storage().acceptInvite({ agent, user: bob }, group, 'at:space/invite');
    expect(calls[0]!.nsid).toBe('org.atgrp.requestJoin');
    expect(calls[0]!.headers.get('atproto-proxy')).toBe(`${hostDid}#atgrp`);
    expect(calls[0]!.body).toEqual({ group, invite: 'at:space/invite' });
    expect(calls.map((c) => c.nsid)).toEqual(['org.atgrp.requestJoin']);
  });

  it('does not confirm when the host leaves the request pending', async () => {
    const { agent, calls } = fakeAgent(bob, { 'org.atgrp.requestJoin': { json: { status: 'pending' } } });
    await expect(storage().acceptInvite({ agent, user: bob }, group)).rejects.toMatchObject({
      error: 'NotAdmitted'
    });
    expect(calls).toHaveLength(1);
  });

  it('lists pending invites from the host', async () => {
    const { agent, calls } = fakeAgent(bob, {
      'org.atgrp.internal.getActorInvites': {
        json: {
          invites: [
            { group: { did: group, handle: 'trip.groups.test', displayName: 'Trip' }, createdAt: 'T', message: 'hi' }
          ]
        }
      }
    });
    expect(await storage().pendingInvites({ agent, user: bob })).toEqual([
      { group: { did: group, handle: 'trip.groups.test', displayName: 'Trip' }, createdAt: 'T', message: 'hi' }
    ]);
    expect(calls[0]!.headers.get('atproto-proxy')).toBe(`${hostDid}#atgrp`);
  });

  it('lists the person groups from the host, across pages', async () => {
    const { agent, calls } = fakeAgent(bob, {
      'org.atgrp.internal.getActorGroups': (c) =>
        c.params.cursor
          ? { json: { groups: [{ did: 'did:plc:g2', handle: 'b.groups.test' }] } }
          : { json: { cursor: 'n', groups: [{ did: group, handle: 'a.groups.test', displayName: 'A' }] } }
    });
    expect(await storage().myGroups({ agent, user: bob })).toEqual([
      { did: group, handle: 'a.groups.test', displayName: 'A' },
      { did: 'did:plc:g2', handle: 'b.groups.test' }
    ]);
    expect(calls[0]!.params).toMatchObject({ actor: bob });
    expect(calls[0]!.headers.get('atproto-proxy')).toBe(`${hostDid}#atgrp`);
  });

  it('stops at max groups', async () => {
    let n = 0;
    const { agent, calls } = fakeAgent(bob, {
      'org.atgrp.internal.getActorGroups': () => ({
        json: { cursor: 'more', groups: Array.from({ length: 100 }, () => ({ did: `did:plc:g${n++}`, handle: 'g.test' })) }
      })
    });
    const found = await actorGroups(namesFor('org.atgrp'), { agent, user: bob }, hostDid, { max: 500 });
    expect(found).toHaveLength(500);
    expect(found.at(-1)!.did).toBe('did:plc:g499');
    expect(calls).toHaveLength(5);
  });

  it('limits the size of a page and of the whole list', async () => {
    const page = (size: number) => ({
      'org.atgrp.internal.getActorGroups': () => ({ json: { cursor: 'more', groups: [{ did: group, displayName: 'a'.repeat(size) }] } })
    });
    const list = (agent: Agent, total: number) =>
      actorGroups(namesFor('org.atgrp'), { agent, user: bob }, hostDid, { max: 100, bytes: { page: 2000, total } });
    const big = fakeAgent(bob, page(2000));
    await expect(list(big.agent, 10_000)).rejects.toMatchObject({ error: 'ResponseTooLarge' });
    expect(big.calls).toHaveLength(1);
    const many = fakeAgent(bob, page(1000));
    await expect(list(many.agent, 5000)).rejects.toMatchObject({ error: 'ResponseTooLarge' });
    expect(many.calls).toHaveLength(5);
    expect(await list(fakeAgent(bob, page(10)).agent, 1_000_000)).toHaveLength(100);
  });

  it('proxies to the given host', async () => {
    const { agent, calls } = fakeAgent(bob);
    await actorGroups(namesFor('org.atgrp'), { agent, user: bob }, 'did:web:other.test');
    expect(calls[0]!.headers.get('atproto-proxy')).toBe('did:web:other.test#atgrp');
  });

  it('passes the signal to every page', async () => {
    const signals: unknown[] = [];
    const agent: Agent = {
      did: bob,
      async fetchHandler(_path, init) {
        signals.push(init?.signal);
        return Response.json({ groups: [{ did: group }], ...(signals.length === 1 ? { cursor: 'n' } : {}) });
      }
    };
    const { signal } = new AbortController();
    await actorGroups(namesFor('org.atgrp'), { agent, user: bob }, hostDid, { signal });
    expect(signals).toEqual([signal, signal]);
  });

  it('leaves with leaveGroup only', async () => {
    const { agent, calls } = fakeAgent(bob);
    await storage().leaveGroup({ agent, user: bob }, group);
    expect(calls.map((c) => c.nsid)).toEqual(['org.atgrp.leaveGroup']);
  });

  it('leaves through the given host', async () => {
    const { agent, calls } = fakeAgent(bob);
    await storage().leaveGroup({ agent, user: bob }, group, 'did:web:other.test');
    expect(calls[0]!.headers.get('atproto-proxy')).toBe('did:web:other.test#atgrp');
  });

  it('creates an invite-only group with a private meta space through the PDS proxy', async () => {
    const newGroup = 'did:plc:newgroup00000000000000000';
    const { agent, calls } = fakeAgent(alice, {
      'org.atgrp.internal.createGroup': { json: { did: newGroup, meta: 'm', members: 'm' } }
    });
    expect(await storage().createGroup({ agent, user: alice }, { name: 'Ski trip', label: 'ski-trip' })).toEqual({
      did: newGroup
    });
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.body).toEqual({
      handle: 'ski-trip.groups.host.test',
      displayName: 'Ski trip',
      joinPolicy: 'invite',
      metaPublicRead: false
    });
    expect(calls[0]!.headers.get('atproto-proxy')).toBe(`${hostDid}#atgrp`);
  });

  it('passes on the host refusing a taken handle', async () => {
    const { agent } = fakeAgent(alice, {
      'org.atgrp.internal.createGroup': { status: 400, json: { error: 'HandleTaken', message: 'taken' } }
    });
    await expect(storage().createGroup({ agent, user: alice }, { name: 'Ski', label: 'ski' })).rejects.toMatchObject({
      status: 400,
      error: 'HandleTaken'
    });
  });

  it('answers the host handle domain', async () => {
    expect(await storage().handleDomain()).toBe('.groups.host.test');
  });
});
