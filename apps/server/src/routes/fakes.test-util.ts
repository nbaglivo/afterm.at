import type { AppState } from '../auth/state.ts';
import type { LedgerEntry } from '@afterm.at/shared';
import { type AuthService, SignupUnsupported } from '../auth/oauth.ts';
import type { HistoryEntry } from '@afterm.at/shared';
import type { GroupLookup, Identity } from '../groups/finder.ts';
import { ConsentRequired, StorageError } from '../storage/errors.ts';
import type {
  GroupInfo,
  GroupSession,
  GroupStorage,
  HistoryStorage,
  Member,
  PendingInvite,
  PersonalSession,
  PreferenceStorage
} from '../storage/types.ts';
import type { Language } from '../storage/preferences.ts';

const agent = (did: string) => ({ did, fetchHandler: async () => new Response('{}') });

/** A group host in memory: memberships, invites and each group's ledger. */
export class MemoryStorage implements GroupStorage {
  memberships = new Map<string, Map<string, string[]>>();
  invites = new Map<string, { group: string; message?: string }[]>();
  ledgers = new Map<string, LedgerEntry[]>();
  setUp: string[] = [];
  created: { user: string; name: string; label: string; did: string }[] = [];
  refuseCreate = '';
  private n = 0;
  private now = () => '2026-12-05T10:00:00.000Z';

  addMember(group: string, did: string, roles: string[]) {
    if (!this.memberships.has(group)) this.memberships.set(group, new Map());
    this.memberships.get(group)!.set(did, roles);
  }

  async setupGroup(s: GroupSession) {
    this.setUp.push(s.group);
  }
  async groupInfo(s: GroupSession): Promise<GroupInfo> {
    return { did: s.group, handle: 'trip.groups.test', displayName: 'Trip' };
  }
  async membership(s: GroupSession): Promise<Member | null> {
    const roles = this.memberships.get(s.group)?.get(s.user);
    return roles ? { did: s.user, roles } : null;
  }
  async members(s: GroupSession): Promise<Member[]> {
    if (!(await this.membership(s))) throw new StorageError(403, 'NotAuthorized');
    return [...(this.memberships.get(s.group) ?? new Map()).entries()].map(([did, roles]) => ({ did, roles }));
  }
  async invite(s: GroupSession, invitee: string, message?: string) {
    const roles = (await this.membership(s))?.roles ?? [];
    if (!roles.includes('admin')) throw new StorageError(403, 'Forbidden', 'Only admins invite');
    const list = this.invites.get(invitee) ?? [];
    list.push({ group: s.group, ...(message ? { message } : {}) });
    this.invites.set(invitee, list);
    return { uri: `at:space/${invitee}/org.atgrp.inbox/self/${s.group}/org.atgrp.invite/${this.n++}` };
  }
  async listLedger(s: GroupSession) {
    if (!(await this.membership(s))) throw new StorageError(403, 'NotAuthorized');
    return [...(this.ledgers.get(s.group) ?? [])];
  }
  async handleDomain() {
    return '.groups.test';
  }
  async createGroup(p: PersonalSession, { name, label }: { name: string; label: string }) {
    if (this.refuseCreate) throw new StorageError(400, this.refuseCreate);
    const did = `did:plc:new${String(this.n++).padStart(21, '0')}`;
    this.created.push({ user: p.user, name, label, did });
    this.addMember(did, p.user, ['admin', 'member']);
    return { did };
  }
  async myGroups(p: PersonalSession): Promise<GroupInfo[]> {
    return [...this.memberships].filter(([, m]) => m.has(p.user)).map(([did]) => ({ did, handle: 'trip.groups.test' }));
  }
  async pendingInvites(p: PersonalSession): Promise<PendingInvite[]> {
    return (this.invites.get(p.user) ?? []).map((i) => ({
      group: { did: i.group, handle: 'trip.groups.test' },
      createdAt: this.now(),
      ...(i.message ? { message: i.message } : {})
    }));
  }
  async acceptInvite(p: PersonalSession, group: string) {
    const list = this.invites.get(p.user) ?? [];
    if (!list.some((i) => i.group === group)) throw new StorageError(400, 'JoinClosed');
    this.invites.set(p.user, list.filter((i) => i.group !== group));
    this.addMember(group, p.user, ['member']);
  }
  leftThrough: (string | undefined)[] = [];
  async leaveGroup(p: PersonalSession, group: string, hostDid?: string) {
    this.leftThrough.push(hostDid);
    this.memberships.get(group)?.delete(p.user);
  }
}

/** Each person's saved language, as their repo would hold it. */
export class MemoryPreferences implements PreferenceStorage {
  languages = new Map<string, Language>();
  refuse = '';
  async getLanguage(p: PersonalSession) {
    if (this.refuse) throw new StorageError(403, this.refuse);
    return this.languages.get(p.user) ?? null;
  }
  async setLanguage(p: PersonalSession, language: Language) {
    if (this.refuse) throw new StorageError(403, this.refuse);
    this.languages.set(p.user, language);
  }
}

/** Each person's history entries, as their personal space would hold them. */
export class MemoryHistory implements HistoryStorage {
  entries = new Map<string, Map<string, HistoryEntry>>();
  refuse: '' | 'consent' | 'down' = '';
  puts = 0;
  private check() {
    if (this.refuse === 'consent') throw new ConsentRequired();
    if (this.refuse === 'down') throw new StorageError(502, 'UpstreamFailure');
  }
  async get(p: PersonalSession, rkey: string) {
    this.check();
    return this.entries.get(p.user)?.get(rkey) ?? null;
  }
  async put(p: PersonalSession, rkey: string, entry: HistoryEntry) {
    this.check();
    this.puts++;
    if (!this.entries.has(p.user)) this.entries.set(p.user, new Map());
    this.entries.get(p.user)!.set(rkey, entry);
    return `at:space/${p.user}/at.afterm.history/self/${p.user}/at.afterm.historyEntry/${rkey}`;
  }
}

/** Sessions without OAuth: each user's personal session and group sessions. */
export class FakeAuth implements AuthService {
  clientMetadata = { client_id: 'http://localhost' };
  jwks = { keys: [] };
  groupSessions = new Map<string, Set<string>>();
  handles = new Map<string, string>();
  nextLogin = '';
  nextGroup: { group: string; created: boolean; setup?: true } = { group: '', created: false };
  failedState: AppState | null = null;
  async dropGroup(user: string, group: string) {
    this.groupSessions.get(user)?.delete(group);
  }
  failedGroup(_e: unknown, user: string) {
    const s = this.failedState;
    if (!s || s.kind === 'login' || s.user !== user || !s.group) return null;
    return { group: s.group, isNew: s.kind === 'create' || s.setup === true };
  }

  connect(user: string, group: string) {
    if (!this.groupSessions.has(user)) this.groupSessions.set(user, new Set());
    this.groupSessions.get(user)!.add(group);
  }
  loginNonce = '';
  async loginUrl(handle: string, nonce: string) {
    this.loginNonce = nonce;
    return `https://pds.test/authorize?login_hint=${handle}`;
  }
  async signupUrl(provider: string, nonce: string) {
    if (provider.includes('nosignup')) throw new SignupUnsupported(provider);
    this.loginNonce = nonce;
    return `${provider}/authorize?prompt=create`;
  }
  async createdGroupUrl(user: string, group: string) {
    return `https://host.test/authorize?created=${group}&user=${user}`;
  }
  async connectGroupUrl(user: string, group: string, { setup }: { setup?: boolean } = {}) {
    return `https://host.test/authorize?group=${group}&user=${user}${setup ? '&setup=true' : ''}`;
  }
  async finishLogin(_params: URLSearchParams, nonce: string | undefined) {
    if (!nonce || nonce !== this.loginNonce) throw new Error('Login started elsewhere');
    this.signIn(this.nextLogin);
    return this.nextLogin;
  }
  finishError: Error | null = null;
  async finishGroup(user: string) {
    if (this.finishError) throw this.finishError;
    this.connect(user, this.nextGroup.group);
    return this.nextGroup;
  }
  /** Users whose personal session is gone: personalAgent answers null for them. */
  noPersonal = new Set<string>();
  async personalAgent(user: string) {
    return this.noPersonal.has(user) ? null : agent(user);
  }
  async groupAgent(user: string, group: string) {
    return this.groupSessions.get(user)?.has(group) ? agent(group) : null;
  }
  async groupsOf(user: string) {
    return [...(this.groupSessions.get(user) ?? [])];
  }
  signedOut = new Set<string>();
  signIn(user: string) {
    this.signedOut.delete(user);
  }
  async signedIn(user: string) {
    return !this.signedOut.has(user);
  }
  async logout(user: string) {
    this.signedOut.add(user);
  }
  async resolveHandle(handle: string) {
    for (const [did, h] of this.handles) if (h === handle) return did;
    throw new Error('Unable to resolve handle');
  }
  async handleOf(did: string) {
    return this.handles.get(did);
  }
  async resolveIdentity(id: string): Promise<Identity> {
    const did = id.startsWith('did:') ? id : await this.resolveHandle(id);
    const handle = this.handles.get(did);
    return { did, ...(handle ? { handle } : {}), pds: 'https://pds.test' };
  }
}

/** A GroupFinder stand-in: answers from `groups` by DID or handle. */
export class FakeFinder {
  groups = new Map<string, GroupLookup>();
  hostDid = 'did:web:host.test';
  hostError: Error | null = null;
  async lookup(q: string) {
    return this.groups.get(q) ?? null;
  }
  async hostServiceDid(_group: string) {
    if (this.hostError) throw this.hostError;
    return this.hostDid;
  }
}
