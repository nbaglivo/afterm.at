import { LEDGER_SPACE_TYPE, type LedgerEntry } from '@aftermath/shared';
import { at } from '@aftermath/shared/lexicon';
import { ledgerWritePermission } from '../auth/scopes.ts';
import { StorageError } from './errors.ts';
import { type Names, spaceRef } from './names.ts';
import type {
  Agent,
  GroupInfo,
  HostInfo,
  GroupSession,
  GroupStorage,
  LedgerWrite,
  Member,
  PendingInvite,
  PersonalSession
} from './types.ts';

type Xrpc = { params?: Record<string, string | undefined>; body?: unknown; proxy?: string };

async function xrpc<T = any>(agent: Agent, nsid: string, { params, body, proxy }: Xrpc = {}): Promise<T> {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined) query.set(k, v);
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (proxy) headers['atproto-proxy'] = proxy;
  const res = await agent.fetchHandler(`/xrpc/${nsid}${query.size ? `?${query}` : ''}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new StorageError(res.status, json.error ?? 'UpstreamFailure', json.message);
  return json as T;
}

const recordParsers: Record<string, (v: unknown) => { success: boolean }> = {
  'at.afterm.expense': (v) => at.afterm.expense.$safeParse(v),
  'at.afterm.payment': (v) => at.afterm.payment.$safeParse(v),
  'at.afterm.revision': (v) => at.afterm.revision.$safeParse(v)
};

/**
 * The only module that calls Spaces/Groups, against a group host serving
 * the names in `names`. See README.md for what was checked.
 */
export class HostStorage implements GroupStorage {
  private readonly n: Names;
  /** The group host's service DID, for proxying a person's calls through their PDS, and its handle domain. */
  private readonly host: () => Promise<HostInfo>;
  private readonly now: () => string;

  constructor(n: Names, host: () => Promise<HostInfo>, now: () => string = () => new Date().toISOString()) {
    this.n = n;
    this.host = host;
    this.now = now;
  }

  private ledger(group: string) {
    return spaceRef(group, LEDGER_SPACE_TYPE);
  }

  private async proxy() {
    return `${(await this.host()).did}#atgrp`;
  }

  async handleDomain() {
    return (await this.host()).handleDomain;
  }

  async setupGroup({ agent, group }: GroupSession) {
    await xrpc(agent, 'com.atproto.space.putRecord', {
      body: {
        space: spaceRef(group, this.n.meta),
        repo: group,
        collection: this.n.config,
        rkey: 'self',
        record: { $type: this.n.config, joinPolicy: 'invite' }
      }
    });
    const grant = (role: string) => ({ role, read: true, write: true, permissions: [ledgerWritePermission] });
    try {
      await xrpc(agent, 'com.atproto.space.createSpace', {
        body: {
          spaceType: LEDGER_SPACE_TYPE,
          skey: 'self',
          policy: {
            $type: this.n.policy,
            grants: [grant('admin'), grant('member')],
            publicRead: false,
            unlisted: true
          }
        }
      });
    } catch (e) {
      if (!(e instanceof StorageError && e.error === 'SpaceAlreadyExists')) throw e;
    }
  }

  async groupInfo({ agent, group }: GroupSession): Promise<GroupInfo> {
    const info: GroupInfo = { did: group };
    const session = await xrpc(agent, 'com.atproto.server.getSession').catch(() => null);
    if (session?.handle) info.handle = session.handle;
    const about = await xrpc(agent, 'com.atproto.space.getRecord', {
      params: { space: spaceRef(group, this.n.meta), repo: group, collection: this.n.about, rkey: 'self' }
    }).catch(() => null);
    if (about?.value?.displayName) info.displayName = about.value.displayName;
    return info;
  }

  async membership({ agent, group, user }: GroupSession): Promise<Member | null> {
    try {
      const res = await xrpc(agent, 'com.atproto.space.getRecord', {
        params: { space: spaceRef(group, this.n.members), repo: group, collection: this.n.membership, rkey: user }
      });
      const roles = res?.value?.roles;
      return Array.isArray(roles) ? { did: user, roles } : null;
    } catch (e) {
      if (e instanceof StorageError && (e.error === 'RecordNotFound' || e.status === 404)) return null;
      throw e;
    }
  }

  private async *records(agent: Agent, space: string, repo: string, collection?: string) {
    let cursor: string | undefined;
    do {
      const page: { cursor?: string; records: { collection: string; rkey: string; cid: string; value?: unknown }[] } =
        await xrpc(agent, 'com.atproto.space.listRecords', {
          params: { space, repo, collection, limit: '1000', cursor }
        });
      yield* page.records;
      cursor = page.records.length ? page.cursor : undefined;
    } while (cursor);
  }

  async members({ agent, group }: GroupSession): Promise<Member[]> {
    const out: Member[] = [];
    // Only the group's membership records grant access; confirmations don't.
    for await (const r of this.records(agent, spaceRef(group, this.n.members), group, this.n.membership)) {
      const roles = (r.value as { roles?: unknown })?.roles;
      if (r.collection === this.n.membership && Array.isArray(roles)) out.push({ did: r.rkey, roles });
    }
    return out;
  }

  async invite({ agent, group }: GroupSession, invitee: string, message?: string) {
    const record: Record<string, string> = { $type: this.n.invite, createdAt: this.now() };
    if (message) record.message = message;
    const { uri } = await xrpc(agent, 'com.atproto.space.createRecord', {
      body: { space: spaceRef(invitee, this.n.inbox), repo: group, collection: this.n.invite, record }
    });
    return { uri };
  }

  async writeLedger({ agent, group, user }: GroupSession, write: LedgerWrite) {
    const stamp = { createdBy: user, createdAt: this.now() };
    const record: Record<string, unknown> = { ...write, ...stamp };
    if (write.$type === 'at.afterm.revision' && write.record) record.record = { ...write.record, ...stamp };
    // Listing drops what fails the lexicon, so never write it.
    if (!recordParsers[write.$type]?.(record).success) {
      throw new StorageError(400, 'InvalidRecord', 'The record does not match its lexicon');
    }
    const { uri, cid } = await xrpc(agent, 'com.atproto.space.createRecord', {
      body: { space: this.ledger(group), repo: group, collection: write.$type, record, validate: false }
    });
    return { uri, cid };
  }

  async listLedger({ agent, group }: GroupSession): Promise<LedgerEntry[]> {
    const space = this.ledger(group);
    const out: LedgerEntry[] = [];
    for await (const r of this.records(agent, space, group)) {
      const parse = recordParsers[r.collection];
      if (!parse || !parse(r.value).success) continue;
      out.push({ uri: `${space}/${group}/${r.collection}/${r.rkey}`, cid: r.cid, record: r.value as LedgerEntry['record'] });
    }
    return out;
  }

  async myGroups({ agent, user }: PersonalSession): Promise<GroupInfo[]> {
    const out: GroupInfo[] = [];
    const proxy = await this.proxy();
    let cursor: string | undefined;
    do {
      const page = await xrpc(agent, this.n.getActorGroups, { params: { actor: user, limit: '100', cursor }, proxy });
      for (const g of page.groups ?? []) {
        out.push({ did: g.did, handle: g.handle, ...(g.displayName ? { displayName: g.displayName } : {}) });
      }
      cursor = page.groups?.length ? page.cursor : undefined;
    } while (cursor);
    return out;
  }

  async createGroup({ agent }: PersonalSession, { name, label }: { name: string; label: string }) {
    const res = await xrpc(agent, this.n.createGroup, {
      body: { handle: `${label}${await this.handleDomain()}`, displayName: name, joinPolicy: 'invite', metaPublicRead: false },
      proxy: await this.proxy()
    });
    return { did: res.did as string };
  }

  async pendingInvites({ agent }: PersonalSession): Promise<PendingInvite[]> {
    const res = await xrpc(agent, this.n.getActorInvites, { proxy: await this.proxy() });
    return (res.invites ?? []).map((i: any) => {
      const invite: PendingInvite = {
        group: { did: i.group.did, handle: i.group.handle, ...(i.group.displayName ? { displayName: i.group.displayName } : {}) },
        createdAt: i.createdAt
      };
      if (i.message) invite.message = i.message;
      return invite;
    });
  }

  async acceptInvite({ agent, user }: PersonalSession, group: string, invite?: string) {
    const res = await xrpc(agent, this.n.requestJoin, {
      body: { group, ...(invite ? { invite } : {}) },
      proxy: await this.proxy()
    });
    if (res.status !== 'admitted') throw new StorageError(409, 'NotAdmitted', 'The group has not admitted you yet');
    // The membership is the host's; the confirmation is the member's own side
    // and grants nothing, so a PDS without spaces can't stop the join.
    await xrpc(agent, 'com.atproto.space.putRecord', {
      body: {
        space: spaceRef(group, this.n.members),
        repo: user,
        collection: this.n.confirmation,
        rkey: 'self',
        record: { $type: this.n.confirmation, createdAt: this.now() }
      }
    }).catch((e) => console.warn(`could not confirm membership of ${group}: ${e.message ?? e}`));
  }

  async leaveGroup({ agent, user }: PersonalSession, group: string) {
    await xrpc(agent, this.n.leaveGroup, { body: { group }, proxy: await this.proxy() });
    await xrpc(agent, 'com.atproto.space.deleteRecord', {
      body: { space: spaceRef(group, this.n.members), repo: user, collection: this.n.confirmation, rkey: 'self' }
    }).catch(() => {});
  }
}

/** The host's service DID and handle domain, from describeServer, cached. */
export function hostInfoFrom(groupHostUrl: string): () => Promise<HostInfo> {
  let info: Promise<HostInfo> | undefined;
  return () =>
    (info ??= fetch(new URL('/xrpc/com.atproto.server.describeServer', groupHostUrl))
      .then((r) => r.json())
      .then((j: { did: string; availableUserDomains?: string[] }) => {
        const handleDomain = j.availableUserDomains?.[0];
        if (!handleDomain) throw new Error('The group host names no handle domain');
        return { did: j.did, handleDomain };
      })
      .catch((e) => {
        info = undefined;
        throw e;
      }));
}
