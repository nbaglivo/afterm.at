import type { LedgerEntry } from '@afterm.at/shared';
import type { LegacyLedgerReader } from './ledger.ts';
import type { GroupInfo, GroupSession, GroupStorage, Member, PendingInvite, PersonalSession } from './types.ts';

type Entry<T> = { value: T; expires: number };

/** Group storage that remembers who is in a group for a short while. A rejection is never remembered. */
export class CachedDirectory implements GroupStorage, LegacyLedgerReader {
  private readonly inner: GroupStorage & LegacyLedgerReader;
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly memberships = new Map<string, Entry<Member | null>>();
  private readonly lists = new Map<string, Entry<Member[]>>();

  constructor(inner: GroupStorage & LegacyLedgerReader, ttlMs = 60_000, now: () => number = Date.now) {
    this.inner = inner;
    this.ttlMs = ttlMs;
    this.now = now;
  }

  /** Drops what is remembered about a user in a group, and the group's member list. */
  forget(group: string, user: string): void {
    this.memberships.delete(`${group}|${user}`);
    this.lists.delete(group);
  }

  private async cached<T>(cache: Map<string, Entry<T>>, key: string, load: () => Promise<T>): Promise<T> {
    const hit = cache.get(key);
    if (hit && this.now() <= hit.expires) return hit.value;
    const value = await load();
    cache.set(key, { value, expires: this.now() + this.ttlMs });
    return value;
  }

  membership(s: GroupSession): Promise<Member | null> {
    return this.cached(this.memberships, `${s.group}|${s.user}`, () => this.inner.membership(s));
  }
  members(s: GroupSession): Promise<Member[]> {
    return this.cached(this.lists, s.group, () => this.inner.members(s));
  }

  setupGroup(s: GroupSession): Promise<void> {
    return this.inner.setupGroup(s);
  }
  groupInfo(s: GroupSession): Promise<GroupInfo> {
    return this.inner.groupInfo(s);
  }
  invite(s: GroupSession, invitee: string, message?: string): Promise<{ uri: string }> {
    return this.inner.invite(s, invitee, message);
  }
  handleDomain(): Promise<string> {
    return this.inner.handleDomain();
  }
  createGroup(p: PersonalSession, input: { name: string; label: string }): Promise<{ did: string }> {
    return this.inner.createGroup(p, input);
  }
  myGroups(p: PersonalSession): Promise<GroupInfo[]> {
    return this.inner.myGroups(p);
  }
  pendingInvites(p: PersonalSession): Promise<PendingInvite[]> {
    return this.inner.pendingInvites(p);
  }
  acceptInvite(p: PersonalSession, group: string, invite?: string): Promise<void> {
    return this.inner.acceptInvite(p, group, invite);
  }
  leaveGroup(p: PersonalSession, group: string, hostDid?: string): Promise<void> {
    return this.inner.leaveGroup(p, group, hostDid);
  }
  listLedger(s: GroupSession): Promise<LedgerEntry[]> {
    return this.inner.listLedger(s);
  }
}
