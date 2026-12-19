import { LEDGER_SPACE_TYPE, type LedgerEntry } from '@afterm.at/shared';
import { StorageError } from './errors.ts';
import { recordParsers } from './ledger-db.ts';
import type { LegacyLedgerReader } from './ledger.ts';
import { type Names, spaceRef } from './names.ts';
import { xrpc } from './xrpc.ts';
import type {
  Agent,
  GroupInfo,
  HostInfo,
  GroupSession,
  GroupStorage,
  Member,
  PendingInvite,
  PersonalSession
} from './types.ts';

/**
 * The only module that calls Spaces/Groups, against a group host serving
 * the names in `names`. See README.md for what was checked.
 */
export class HostStorage implements GroupStorage, LegacyLedgerReader {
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

  async myGroups(p: PersonalSession): Promise<GroupInfo[]> {
    return actorGroups(this.n, p, (await this.host()).did);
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

  async acceptInvite({ agent }: PersonalSession, group: string, invite?: string) {
    const res = await xrpc(agent, this.n.requestJoin, {
      body: { group, ...(invite ? { invite } : {}) },
      proxy: await this.proxy()
    });
    if (res.status !== 'admitted') throw new StorageError(409, 'NotAdmitted', 'The group has not admitted you yet');
  }

  async leaveGroup({ agent }: PersonalSession, group: string, hostDid?: string) {
    const proxy = hostDid ? `${hostDid}#atgrp` : await this.proxy();
    await xrpc(agent, this.n.leaveGroup, { body: { group }, proxy });
  }
}

/**
 * The groups a person is in on the host with the service DID `hostDid`, asked through their PDS: all, or the first `max`.
 * With `bytes`, a page or a whole list over its size is refused.
 */
export async function actorGroups(
  n: Names,
  { agent, user }: PersonalSession,
  hostDid: string,
  { signal, max = Infinity, bytes }: { signal?: AbortSignal; max?: number; bytes?: { page: number; total: number } } = {}
): Promise<GroupInfo[]> {
  const out: GroupInfo[] = [];
  const proxy = `${hostDid}#atgrp`;
  let left = bytes?.total ?? 0;
  let cursor: string | undefined;
  do {
    const page = await xrpc(agent, n.getActorGroups, {
      params: { actor: user, limit: '100', cursor },
      proxy,
      signal,
      ...(bytes ? { maxBytes: Math.min(bytes.page, left), onBytes: (size) => (left -= size) } : {})
    });
    for (const g of page.groups ?? []) {
      out.push({ did: g.did, handle: g.handle, ...(g.displayName ? { displayName: g.displayName } : {}) });
      if (out.length >= max) return out;
    }
    cursor = page.groups?.length ? page.cursor : undefined;
  } while (cursor);
  return out;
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
