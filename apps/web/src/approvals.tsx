import { type ReactNode, createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ApiError, type GroupInfo, type Invite, api } from './api.ts';
import { type CreatedGroup, type Place, createdGroup } from './created-group.ts';
import { paths } from './router.ts';

const CHANNEL = 'afterm.groups';

const PROBLEMS = ['NotAMember', 'GroupSignIn', 'GroupNotReady', 'GroupFailed'] as const;
export type Problem = (typeof PROBLEMS)[number];

/** How far a group is from being connected. */
export type Approval =
  | { kind: 'opening' }
  /** `blocked`: the new tab was blocked or closed, so the host is opened again from here. */
  | { kind: 'waiting'; blocked?: true }
  | { kind: 'connected'; group: GroupInfo }
  | { kind: 'failed'; problem: Problem }
  /** Our own request failed. */
  | { kind: 'error'; error: unknown };

/** How a group's sign-in ended, as the new tab tells the others. */
export type Outcome = { group: string; problem?: Problem };

const isOutcome = (v: Partial<Outcome> | null | undefined): v is Outcome =>
  typeof v?.group === 'string' && (v.problem === undefined || PROBLEMS.includes(v.problem));

/** Tells the other Afterm tabs how a sign-in ended. */
export function announce(outcome: Outcome): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(outcome);
  channel.close();
}

type Tracked = {
  state: Approval;
  /** Changes with every try, so the answers to an older one are told apart. */
  attempt: number;
  /** How many problems were told: a check that began before one doesn't undo it. */
  problems: number;
  /** A new group: connecting it also runs its first-time setup. */
  setup?: true;
  /** The new tab said its setup isn't done, which /api/groups can't tell: only the new tab can say it is. */
  unready?: true;
  host?: string;
  /** Not accepted yet, as far as we know. */
  invite?: Invite;
  created?: CreatedGroup;
};

let attempts = 0;
// Grows when the person signs out: what was under way for them no longer counts.
let person = 0;

/** Forgets the groups being approved: the next person to sign in here must not find them. */
export function forgetApprovals() {
  person++;
  createdGroup.clear();
}

/** Opens the new tab on our own page. Only while a press is handled, or the browser blocks it. */
const openTab = (host?: string) =>
  // Not `noopener`, which gives no tab back: sendTab cuts the link.
  window.open(host ? `${paths.connecting}?host=${encodeURIComponent(host)}` : paths.connecting, '_blank');

/**
 * Sends the tab to the host, which can't reach back to this one. Without a tab, the person is asked to open
 * it again: the address expires within minutes, so it isn't kept.
 */
function sendTab(tab: Window | null, url: string): Approval {
  try {
    if (tab && !tab.closed) {
      tab.opener = null;
      tab.location.replace(url);
      return { kind: 'waiting' };
    }
  } catch {
    // The person took the tab to another site.
  }
  return { kind: 'waiting', blocked: true };
}

const unfinished = (created: CreatedGroup): Tracked => ({
  state: { kind: 'failed', problem: 'GroupNotReady' },
  attempt: ++attempts,
  problems: 0,
  setup: true,
  unready: created.unready,
  created
});

type Snapshot = { groups: ReadonlyMap<string, Tracked>; revision: number };

function createApprovals() {
  let snapshot: Snapshot = { groups: new Map(createdGroup.list().map((g) => [g.did, unfinished(g)])), revision: 0 };
  /** The invites accepted before, whatever came of it. */
  const accepted = new Set<string>();
  const listeners = new Set<() => void>();

  const get = (group: string) => snapshot.groups.get(group);
  const put = (group: string, tracked: Tracked | undefined, revision = snapshot.revision) => {
    const groups = new Map(snapshot.groups);
    if (tracked) groups.set(group, tracked);
    else groups.delete(group);
    snapshot = { groups, revision };
    listeners.forEach((l) => l());
  };

  const start = (group: string, more: Partial<Tracked>) => {
    const before = get(group);
    const attempt = ++attempts;
    const tracked: Tracked = { problems: 0, ...before, ...more, attempt, state: { kind: 'opening' } };
    const tab = openTab(tracked.host);
    put(group, tracked);
    const by = person;
    const current = () => {
      const now = get(group);
      return by === person && now?.attempt === attempt ? now : null;
    };
    const { invite, setup } = tracked;
    const ask = async () => {
      if (!invite) return api.connect(group, setup && { setup });
      const id = invite.uri ?? group;
      const again = accepted.has(id);
      accepted.add(id);
      try {
        return await api.accept(group, invite.uri);
      } catch (e) {
        // The first time may have worked, and its answer been lost: then they are a member, and only sign in.
        // Only a refusal of the invite itself, which the host answers with 400 (an invite no longer waiting).
        // A member asking again is answered admitted. Not 409, still waiting to be admitted, which signing in
        // can't change, nor 401 or 403, about the session.
        const refused = e instanceof ApiError && e.status === 400;
        if (!again || !refused || !current()) throw e;
        return api.connect(group).catch(() => Promise.reject(e));
      }
    };
    ask().then(
      ({ url }) => {
        const now = current();
        if (now) put(group, { ...now, invite: undefined, state: sendTab(tab, url) });
        else tab?.close();
      },
      (error) => {
        tab?.close();
        const now = current();
        if (now) put(group, { ...now, state: { kind: 'error', error } });
      }
    );
  };

  /** Asks the server which of these groups are connected. Nothing else it says, or not answering, changes them. */
  const check = async (asked: [string, Tracked][]) => {
    const by = person;
    const { groups } = await api.groups().catch(() => ({ groups: [] as GroupInfo[] }));
    if (by !== person) return;
    for (const [did, then] of asked) {
      const group = groups.find((g) => g.did === did && g.connected === true);
      const now = get(did);
      if (!group || !now || now.attempt !== then.attempt || now.problems !== then.problems) continue;
      createdGroup.clear(did);
      put(
        did,
        { ...now, attempt: ++attempts, unready: undefined, invite: undefined, state: { kind: 'connected', group } },
        snapshot.revision + 1
      );
    }
  };

  let checking = false;
  let again = false;
  /** The page is shown: an outcome may have been missed. */
  const shown = () => {
    const asked = [...snapshot.groups].filter(
      ([, { state, unready }]) => !unready && (state.kind === 'waiting' || state.kind === 'failed')
    );
    if (!asked.length) return;
    if (checking) {
      again = true;
      return;
    }
    checking = true;
    void check(asked).finally(() => {
      checking = false;
      if (!again) return;
      again = false;
      shown();
    });
  };

  const told = (outcome: unknown) => {
    if (!isOutcome(outcome as Partial<Outcome>)) return;
    const { group, problem } = outcome as Outcome;
    const now = get(group);
    if (!now) return;
    if (!problem) {
      if (now.state.kind !== 'connected') void check([[group, now]]);
      return;
    }
    // Kept for a reload. It was forgotten if the server already listed it as connected.
    if (problem === 'GroupNotReady' && now.created) {
      createdGroup.set({ ...now.created, unready: true }, now.created.place);
    }
    put(group, {
      ...now,
      problems: now.problems + 1,
      ...(problem === 'GroupNotReady' ? { setup: true, unready: true } : {}),
      state: { kind: 'failed', problem }
    });
  };

  return {
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    snapshot: () => snapshot,
    /** Follows the other tabs, and this page being shown, until the returned function is called. */
    listen: () => {
      const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
      if (channel) channel.onmessage = (e) => told(e.data);
      const visible = () => {
        if (document.visibilityState === 'visible') shown();
      };
      window.addEventListener('focus', shown);
      document.addEventListener('visibilitychange', visible);
      // A group created before a reload may be connected by now.
      shown();
      return () => {
        again = false;
        channel?.close();
        window.removeEventListener('focus', shown);
        document.removeEventListener('visibilitychange', visible);
      };
    },
    /** Also opens the host again, and tries again. */
    connect: (group: string, { setup, host }: { setup?: true; host?: string } = {}) =>
      start(group, {
        ...(setup || createdGroup.find(group) ? { setup: true } : {}),
        ...(host ? { host } : {})
      }),
    accept: (invite: Invite) => start(invite.group.did, { invite }),
    /** Answers the new group's DID, or rejects if it wasn't created. */
    create: async (name: string, handle: string, place: Place): Promise<string> => {
      const tab = openTab();
      const by = person;
      const made = await api.createGroup(name.trim(), handle).catch((e) => {
        tab?.close();
        throw e;
      });
      const { group, url } = made;
      if (by !== person) {
        tab?.close();
        return group;
      }
      createdGroup.set({ did: group, displayName: name.trim() }, place);
      if (!url) tab?.close();
      const tracked = unfinished(createdGroup.find(group)!);
      put(group, url ? { ...tracked, state: sendTab(tab, url) } : tracked);
      return group;
    },
    /** Only stops waiting: approving it later still connects it. */
    cancel: (group: string) => {
      const created = createdGroup.find(group);
      put(group, created ? { ...get(group), ...unfinished(created) } : undefined);
    }
  };
}

type Store = ReturnType<typeof createApprovals>;
const Context = createContext<Store | null>(null);

/** Keeps the groups being approved on their hosts while the pages inside change. */
export function ApprovalsProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createApprovals);
  useEffect(() => store.listen(), [store]);
  return <Context.Provider value={store}>{children}</Context.Provider>;
}

export function useApprovals(): {
  of: (group: string) => Approval | undefined;
  /** Opens the group's host in a new tab: call it while the press is handled. Also to open it again or try again. */
  connect: (group: string, opts?: { setup?: true; host?: string }) => void;
  accept: (invite: Invite) => void;
  /** Answers the new group's DID, or rejects if it wasn't created. */
  create: (name: string, handle: string, place: Place) => Promise<string>;
  cancel: (group: string) => void;
  /** Grows when a group connects: pages load their groups again. */
  revision: number;
} {
  const store = useContext(Context);
  if (!store) throw new Error('useApprovals needs an ApprovalsProvider');
  const { groups, revision } = useSyncExternalStore(store.subscribe, store.snapshot);
  const { connect, accept, create, cancel } = store;
  return useMemo(
    () => ({ of: (group: string) => groups.get(group)?.state, connect, accept, create, cancel, revision }),
    [groups, revision, connect, accept, create, cancel]
  );
}
