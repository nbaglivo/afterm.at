import type { Expense, HistoryEntry, Payment, Revision } from '@aftermath/shared';
import type { Language } from './preferences.ts';

/** A session the storage module calls XRPC through (an OAuthSession is one). */
export type Agent = {
  did: string;
  fetchHandler(pathname: string, init?: RequestInit): Promise<Response>;
};

/** A member's own group session, with the member it belongs to. */
export type GroupSession = { agent: Agent; group: string; user: string };

/** A person's own session with their PDS. */
export type PersonalSession = { agent: Agent; user: string };

export type Member = { did: string; roles: string[] };

/** The group host: its service DID and the domain its groups' handles sit under (with its leading dot). */
export type HostInfo = { did: string; handleDomain: string };
export type GroupInfo = { did: string; handle?: string; displayName?: string };
export type PendingInvite = {
  group: GroupInfo;
  message?: string;
  createdAt: string;
  /** The invite record in the person's inbox, when it could be read. */
  uri?: string;
};

/** Ledger content as a member submits it: createdBy/createdAt are set by storage. */
export type LedgerWrite =
  | Omit<Expense, 'createdBy' | 'createdAt'>
  | Omit<Payment, 'createdBy' | 'createdAt'>
  | {
      $type: 'at.afterm.revision';
      subject: Revision['subject'];
      action: 'update' | 'delete';
      record?: Omit<Expense, 'createdBy' | 'createdAt'> | Omit<Payment, 'createdBy' | 'createdAt'>;
    };

/** The only way the backend touches Spaces/Groups. */
export interface GroupStorage {
  /** On a new group, or an admin connecting: sets the join policy to `invite`. */
  setupGroup(s: GroupSession): Promise<void>;
  groupInfo(s: GroupSession): Promise<GroupInfo>;
  /** The caller's membership record, or null. Only membership grants access. */
  membership(s: GroupSession): Promise<Member | null>;
  members(s: GroupSession): Promise<Member[]>;
  /** Admin only, enforced by the host: an invite in the invitee's inbox. */
  invite(s: GroupSession, invitee: string, message?: string): Promise<{ uri: string }>;

  /** The domain new groups' handles sit under, with its leading dot. */
  handleDomain(): Promise<string>;
  /** createGroup through the person's PDS: they found it, invite-only, its meta space private. */
  createGroup(p: PersonalSession, input: { name: string; label: string }): Promise<{ did: string }>;
  /** The groups on the host the person is in. */
  myGroups(p: PersonalSession): Promise<GroupInfo[]>;
  pendingInvites(p: PersonalSession): Promise<PendingInvite[]>;
  /** requestJoin with the invite. */
  acceptInvite(p: PersonalSession, group: string, invite?: string): Promise<void>;
  /** Through the group's own host, `hostDid`, or the configured host when left out. */
  leaveGroup(p: PersonalSession, group: string, hostDid?: string): Promise<void>;
}

/** The person's own preferences, in their repo. */
export interface PreferenceStorage {
  /** The saved UI language, or null when there is none. */
  getLanguage(p: PersonalSession): Promise<Language | null>;
  setLanguage(p: PersonalSession, language: Language): Promise<void>;
}

/** A person's confirmed expenses, in a private personal space on their own PDS. */
export interface HistoryStorage {
  /** The person's history entry for this key, or null. */
  get(p: PersonalSession, rkey: string): Promise<HistoryEntry | null>;
  /** Writes the entry, creating the space first if needed. Returns the record's uri. */
  put(p: PersonalSession, rkey: string, entry: HistoryEntry): Promise<string>;
}
