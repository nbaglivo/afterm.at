import type { Balances } from '@afterm.at/shared/balances';
import type { LedgerItem } from '@afterm.at/shared/ledger';
import type { Transfer } from '@afterm.at/shared/settle';
import type { FieldError } from '@afterm.at/shared/split';

export class ApiError extends Error {
  status: number;
  error: string;
  errors: FieldError[];
  constructor(status: number, body: { error?: string; message?: string; errors?: FieldError[] }) {
    super(body.message ?? body.errors?.map((e) => e.message).join('. ') ?? body.error ?? `HTTP ${status}`);
    this.status = status;
    this.error = body.error ?? (body.errors ? 'InvalidInput' : 'Error');
    this.errors = body.errors ?? [];
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: method === 'GET' ? {} : { 'content-type': 'application/json' },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) })
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json);
  return json as T;
}

export type Connection = { id: string; name: string; domain: string | null; createdAt: string; lastUsedAt: string | null };

export type GroupInfo = { did: string; handle?: string; displayName?: string; connected?: boolean };
/** A group found by its handle, DID or link: `host` is its host's bare hostname. */
export type GroupLookup = {
  did: string;
  handle?: string;
  host: string;
  displayName?: string;
  avatar?: string;
  isGroup: boolean;
  connected: boolean;
};
/** Where a group sign-in starts, and returns to: Manage groups or a step of the welcome screen. */
export type From = 'groups' | 'welcome-find' | 'welcome-add';
/** Whether a person's groups are looked for on other hosts: `ask` until they choose. */
export type SearchState = 'unavailable' | 'ask' | 'on' | 'off';
/** A group found on another host: `host` is its bare hostname. */
export type FoundGroup = { did: string; handle?: string; displayName?: string; host: string };
export type Member = { did: string; roles: string[] };
export type Invite = { group: GroupInfo; message?: string; createdAt: string; uri?: string };
export type GroupView = {
  group: GroupInfo;
  /** The group host's console page for the group, when it has one. */
  manageUrl?: string;
  me: { did: string; roles: string[]; isAdmin: boolean };
  members: Member[];
  people: Record<string, string | null>;
  /** Profile picture per DID, for those who have one. */
  avatars?: Record<string, string>;
  items: LedgerItem[];
  balances: Balances;
  transfers: Transfer[];
  confirmations: Record<string, Confirmation>;
};
export type Confirmation = { mine: 'unconfirmed' | 'changed' | 'removed' | null; waiting: string[] };
export type Me = { did: string; handle?: string; displayName?: string; avatar?: string; language?: 'en' | 'es' | null };
export type GroupSummary = GroupInfo & {
  members: number;
  /** My net balance per currency, in minor units: positive is owed to me. */
  balance: Record<string, number>;
  /** What expenses added up to since the asked date, per currency. */
  spent: Record<string, number>;
  /** Expenses waiting for my confirmation. */
  pending: number;
};

export type AuthRequest = {
  client: { name: string; kind: 'cimd' | 'dcr'; domain: string | null; redirectHost: string };
  scope: string;
};

const g = (group: string) => `/api/groups/${encodeURIComponent(group)}`;

export const api = {
  me: () => request<Me>('GET', '/api/me'),
  login: (handle: string, returnTo?: string) =>
    request<{ url: string }>('POST', '/api/login', returnTo ? { handle, returnTo } : { handle }),
  authRequest: (id: string) => request<AuthRequest>('GET', `/api/oauth/requests/${encodeURIComponent(id)}`),
  approveRequest: (id: string) =>
    request<{ redirect: string }>('POST', `/api/oauth/requests/${encodeURIComponent(id)}/approve`),
  denyRequest: (id: string) => request<{ redirect: string }>('POST', `/api/oauth/requests/${encodeURIComponent(id)}/deny`),
  signup: (provider: string) => request<{ url: string }>('POST', '/api/signup', { provider }),
  logout: () => request('POST', '/api/logout'),
  setLanguage: (language: 'en' | 'es') => request<{ language: string }>('PUT', '/api/preferences', { language }),
  groups: () => request<{ groups: GroupInfo[] }>('GET', '/api/groups'),
  summary: (since: string) => request<{ groups: GroupSummary[] }>('GET', `/api/summary?since=${encodeURIComponent(since)}`),
  host: () => request<{ handleDomain: string }>('GET', '/api/host'),
  /** Without `url`, the group was created but its sign-in couldn't start. */
  createGroup: (name: string, handle: string, from?: From) =>
    request<{ group: string; url?: string }>('POST', '/api/groups', { name, handle, ...(from ? { from } : {}) }),
  lookupGroup: (q: string) => request<GroupLookup>('GET', `/api/group-lookup?q=${encodeURIComponent(q)}`),
  /** `setup` finishes a new group whose first sign-in or setup was not. Without `opts`, the group's page opens after. */
  connect: (group: string, opts?: { from?: From; setup?: true }) =>
    request<{ url: string }>('POST', `${g(group)}/connect`, opts),
  /** Only reads the choice: no host is asked. */
  groupSearch: () => request<{ search: SearchState }>('GET', '/api/group-search'),
  setGroupSearch: (on: boolean) => request<{ search: SearchState }>('PUT', '/api/group-search', { on }),
  foundGroups: () =>
    request<{ search: SearchState; groups: FoundGroup[]; incomplete: boolean }>('GET', '/api/found-groups'),
  /** Whether the person has finished or closed the welcome screen. */
  welcome: () => request<{ seen: boolean }>('GET', '/api/welcome'),
  welcomeSeen: () => request<{ seen: boolean }>('PUT', '/api/welcome'),
  invites: () => request<{ invites: Invite[] }>('GET', '/api/invites'),
  leave: (group: string) => request<{ ok: true }>('POST', `/api/leave/${encodeURIComponent(group)}`),
  accept: (group: string, invite?: string) =>
    request<{ url: string }>('POST', `/api/invites/${encodeURIComponent(group)}/accept`, invite ? { invite } : {}),
  group: (group: string) => request<GroupView>('GET', g(group)),
  invite: (group: string, handle: string, message?: string) =>
    request('POST', `${g(group)}/invites`, { handle, ...(message ? { message } : {}) }),
  addExpense: (group: string, draft: unknown) => request<{ uri: string }>('POST', `${g(group)}/expenses`, draft),
  addPayment: (group: string, draft: unknown) => request<{ uri: string }>('POST', `${g(group)}/payments`, draft),
  edit: (group: string, uri: string, draft: object) => request('PUT', `${g(group)}/items`, { uri, ...draft }),
  remove: (group: string, uri: string) => request('DELETE', `${g(group)}/items`, { uri }),
  confirm: (group: string, uri: string, cid: string) => request<{ ok: true }>('POST', `${g(group)}/items/confirm`, { uri, cid }),
  connections: () => request<{ connections: Connection[] }>('GET', '/api/connections'),
  disconnect: (id: string) => request<{ ok: true }>('DELETE', `/api/connections/${encodeURIComponent(id)}`),
  pastHistory: () => request<{ remaining: number }>('GET', '/api/history/past'),
  pastHistoryBatch: () => request<{ written: number; processed: number; failed: number; remaining: number }>('POST', '/api/history/past'),
  history: (group: string, uri: string) =>
    request<{ item: LedgerItem }>('GET', `${g(group)}/history?uri=${encodeURIComponent(uri)}`)
};

/** Leaves for an OAuth page; the backend sends the browser back. */
export function go(url: string) {
  location.assign(url);
}
