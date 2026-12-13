import {
  type Expense,
  type FieldError,
  type LedgerItem,
  AmountError,
  computeBalances,
  formatAmount,
  isCurrency,
  parseAmount,
  settle,
  splitMembers,
  usualCurrency
} from '@aftermath/shared';
import { markSensitive } from '../telemetry/redact.ts';
import type { AuthService } from '../auth/oauth.ts';
import type { Expenses, LedgerView } from '../expenses/service.ts';
import type { GroupInfo, GroupSession, GroupStorage } from '../storage/types.ts';

export type ToolDeps = {
  auth: AuthService;
  storage: GroupStorage;
  expenses: Expenses;
  displayNames: (dids: string[]) => Promise<Record<string, string>>;
  webUrl: string;
  now?: () => number;
};
export type GroupRef = { id: string; name: string; handle?: string; connected: boolean; url: string };
export type PersonRef = { did: string; handle?: string; displayName?: string };
export type GroupListing = GroupRef & { members?: PersonRef[]; usualCurrency?: string };
/** `text` from formatAmount, like "-30.00 EUR". */
export type Money = { minor: number; currency: string; text: string };
export type ToolError = {
  ok: false;
  code:
    | 'NotFound'
    | 'Ambiguous'
    | 'NotConnected'
    | 'NotAMember'
    | 'UnknownMember'
    | 'NotAnAmount'
    | 'TooManyDecimals'
    | 'AmountTooLarge'
    | 'UnknownCurrency'
    | 'Invalid';
  message: string;
  candidates?: GroupRef[];
  members?: PersonRef[];
  errors?: FieldError[];
};
export type AddExpenseInput = {
  group: string;
  title: string;
  amount: string;
  currency?: string;
  paidBy?: string;
  participants?: string[];
  allowDuplicate?: boolean;
};
export type AddedExpense = {
  ok: true;
  status: 'added' | 'duplicate';
  group: GroupRef;
  expense: { uri: string; title: string; amount: Money; paidBy: PersonRef; participants: PersonRef[] };
  balance: Money[];
  historyNote?: string;
};
export type Balance = { ok: true; group: GroupRef; balance: Money[]; transfers: { from: PersonRef; to: PersonRef; amount: Money }[] };

/** An expense the same person added this recently, with the same content, is taken for a retry. */
export const DEDUPE_WINDOW_MS = 120_000;
export const HISTORY_NOTE = 'Your private history entry may need confirming next time you open Afterm.at.';

const fail = (code: ToolError['code'], message: string, more: Partial<ToolError> = {}): ToolError => ({ ok: false, code, message, ...more });
const money = (minor: number, currency: string): Money => ({ minor, currency, text: formatAmount(minor, currency) });
const bare = (s: string) => s.trim().replace(/^@/, '').toLowerCase();

type Known = { ref: GroupRef; info: GroupInfo };

/** The same groups as GET /api/groups: the host's list for the person, plus every group session. */
async function knownGroups({ auth, storage, webUrl }: ToolDeps, user: string): Promise<Known[]> {
  const personal = await auth.personalAgent(user);
  const listed: GroupInfo[] = personal ? await storage.myGroups({ agent: personal, user }).catch(() => []) : [];
  const sessions = new Set(await auth.groupsOf(user));
  const out: Known[] = [];
  for (const did of new Set([...listed.map((g) => g.did), ...sessions])) {
    const fallback = listed.find((g) => g.did === did) ?? { did };
    const agent = sessions.has(did) ? await auth.groupAgent(user, did) : null;
    const info = agent ? await storage.groupInfo({ agent, group: did, user }).catch(() => fallback) : fallback;
    const ref: GroupRef = {
      id: did,
      name: info.displayName || info.handle || did,
      ...(info.handle ? { handle: info.handle } : {}),
      connected: Boolean(agent),
      url: `${webUrl}/groups/${encodeURIComponent(did)}`
    };
    out.push({ ref, info });
  }
  return out;
}

/** DID, then handle, then name, then a unique substring of name or handle; first step with a match wins. */
function findGroup(groups: Known[], query: string): Known | ToolError {
  const q = query.trim();
  const b = bare(q);
  const steps: ((g: GroupRef) => boolean)[] = [
    (g) => g.id === q,
    (g) => g.handle?.toLowerCase() === b,
    (g) => g.name.toLowerCase() === q.toLowerCase(),
    (g) => Boolean(b) && (g.name.toLowerCase().includes(b) || Boolean(g.handle?.toLowerCase().includes(b)))
  ];
  for (const step of steps) {
    const found = groups.filter((g) => step(g.ref));
    if (found.length === 1) return found[0]!;
    if (found.length > 1)
      return fail('Ambiguous', `"${query}" matches several groups; name one of them`, { candidates: found.map((g) => g.ref) });
  }
  return fail('NotFound', `No group matches "${query}"`, { candidates: groups.map((g) => g.ref) });
}

const notConnected = (g: GroupRef) =>
  fail('NotConnected', `Afterm.at is not connected to ${g.name} yet. Open ${g.url} to connect it, then try again.`, {
    candidates: [g]
  });

type Open = { group: GroupRef; session: GroupSession };

async function openGroup(d: ToolDeps, user: string, query: string): Promise<Open | ToolError> {
  const found = findGroup(await knownGroups(d, user), query);
  if ('ok' in found) return found;
  if (!found.ref.connected) return notConnected(found.ref);
  const opened = await d.expenses.open(user, found.ref.id);
  if (!opened.ok)
    return opened.error === 'NotConnected'
      ? notConnected(found.ref)
      : fail('NotAMember', `You are not a member of ${found.ref.name}`, { candidates: [found.ref] });
  return { group: found.ref, session: opened.session };
}

/** Handles and display names for `dids`; a lookup that fails just leaves them out. */
async function people(d: ToolDeps, dids: string[]): Promise<Map<string, PersonRef>> {
  const unique = [...new Set(dids)];
  const [names, handles] = await Promise.all([
    d.displayNames(unique).catch(() => ({}) as Record<string, string>),
    Promise.all(unique.map((did) => d.auth.handleOf(did).catch(() => undefined)))
  ]);
  return new Map(
    unique.map((did, i) => {
      const handle = handles[i];
      const displayName = names[did];
      return [did, { did, ...(handle ? { handle } : {}), ...(displayName ? { displayName } : {}) }];
    })
  );
}

const refsOf = (known: Map<string, PersonRef>, dids: string[]) => dids.map((did) => known.get(did) ?? { did });

function balanceOf(d: ToolDeps, view: LedgerView, user: string) {
  const { balance, transfers } = d.expenses.balanceOf(view, user);
  return {
    balance: Object.entries(balance)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([currency, minor]) => money(minor, currency)),
    transfers
  };
}

export async function listGroups(d: ToolDeps, user: string, query?: string): Promise<{ ok: true; groups: GroupListing[] }> {
  const q = query ? bare(query) : '';
  const groups = (await knownGroups(d, user))
    .map((g) => g.ref)
    .filter((g) => !q || g.name.toLowerCase().includes(q) || Boolean(g.handle?.toLowerCase().includes(q)));
  return {
    ok: true,
    groups: await Promise.all(
      groups.map(async (g): Promise<GroupListing> => {
        if (!g.connected) return g;
        try {
          const opened = await d.expenses.open(user, g.id);
          // A session for a group the person left (or lost) must not look usable.
          if (!opened.ok) return { ...g, connected: false };
          const [dids, view] = await Promise.all([d.expenses.memberDids(opened.session), d.expenses.view(opened.session)]);
          return { ...g, members: refsOf(await people(d, dids), dids), usualCurrency: usualCurrency(view.items) };
        } catch {
          return g;
        }
      })
    )
  };
}

/** A member by DID or handle (any case, `@` optional). */
function findMember(members: Map<string, PersonRef>, who: string): string | undefined {
  const w = who.trim();
  if (members.has(w)) return w;
  const b = bare(w);
  for (const p of members.values()) if (p.handle?.toLowerCase() === b) return p.did;
  return undefined;
}

const sameSet = (a: string[], b: string[]) => {
  const x = new Set(a);
  const y = new Set(b);
  return x.size === y.size && [...x].every((v) => y.has(v));
};

function findDuplicate(
  items: LedgerItem[],
  user: string,
  now: number,
  e: { title: string; amount: number; currency: string; paidBy: string; participants: string[] }
) {
  const title = e.title.trim().toLowerCase();
  return items.find((i) => {
    if (i.kind !== 'expense' || i.deleted || !i.current || i.createdBy !== user) return false;
    if (now - Date.parse(i.createdAt) > DEDUPE_WINDOW_MS) return false;
    const c = i.current as Expense;
    return (
      c.title.trim().toLowerCase() === title &&
      c.amount === e.amount &&
      c.currency === e.currency &&
      c.paidBy === e.paidBy &&
      sameSet(splitMembers(c.split), e.participants)
    );
  });
}

function parse(amount: string, currency: string): number | ToolError {
  try {
    return parseAmount(String(amount), currency);
  } catch (e) {
    if (!(e instanceof AmountError)) throw e;
    if (e.code === 'NotAnAmount') return fail('NotAnAmount', `${e.message}; use digits like 12.50`);
    return fail(e.code, e.message);
  }
}

// Per (user, group): an assistant retrying a slow add_expense must find the first write in the dedupe check.
const running = new Map<string, Promise<unknown>>();

function oneAtATime<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (running.get(key) ?? Promise.resolve()).then(fn);
  const tail = run.then(
    () => {},
    () => {}
  );
  running.set(key, tail);
  void tail.then(() => {
    if (running.get(key) === tail) running.delete(key);
  });
  return run;
}

export async function addExpense(d: ToolDeps, user: string, input: AddExpenseInput): Promise<AddedExpense | ToolError> {
  markSensitive(input.title, input.title?.trim(), input.amount);
  const opened = await openGroup(d, user, input.group);
  if ('ok' in opened) return opened;
  return oneAtATime(`${user} ${opened.group.id}`, () => addTo(d, user, input, opened));
}

async function addTo(d: ToolDeps, user: string, input: AddExpenseInput, { group, session }: Open): Promise<AddedExpense | ToolError> {
  const [dids, before] = await Promise.all([d.expenses.memberDids(session), d.expenses.view(session)]);

  const currency = input.currency ? input.currency.trim().toUpperCase() : usualCurrency(before.items);
  if (!isCurrency(currency)) return fail('UnknownCurrency', `"${input.currency}" is not a currency code; use one like EUR or USD`);
  const amount = parse(input.amount, currency);
  if (typeof amount !== 'number') return amount;

  const known = await people(d, dids);
  const members = new Map(dids.map((did) => [did, known.get(did)!]));
  const unknown = (who: string) =>
    fail('UnknownMember', `${who} is not a member of ${group.name}`, { members: refsOf(known, dids) });
  let paidBy = user;
  if (input.paidBy) {
    const did = findMember(members, input.paidBy);
    if (!did) return unknown(input.paidBy);
    paidBy = did;
  }
  let participants = dids;
  if (input.participants?.length) {
    participants = [];
    for (const who of input.participants) {
      const did = findMember(members, who);
      if (!did) return unknown(who);
      if (!participants.includes(did)) participants.push(did);
    }
  }

  const answer = (status: AddedExpense['status'], item: { uri: string; title: string }, view: LedgerView): AddedExpense => ({
    ok: true,
    status,
    group,
    expense: {
      uri: item.uri,
      title: item.title,
      amount: money(amount, currency),
      paidBy: known.get(paidBy) ?? { did: paidBy },
      participants: refsOf(known, participants)
    },
    balance: balanceOf(d, view, user).balance
  });

  const now = (d.now ?? Date.now)();
  const title = input.title;
  if (!input.allowDuplicate) {
    const dup = findDuplicate(before.items, user, now, { title, amount, currency, paidBy, participants });
    if (dup) return answer('duplicate', { uri: dup.uri, title: (dup.current as Expense).title }, before);
  }

  const added = await d.expenses.addExpense(session, {
    title,
    amount,
    currency,
    paidBy,
    split: { $type: 'at.afterm.expense#equal', participants: participants as never }
  });
  if (!added.ok) return fail('Invalid', added.errors.map((e) => `${e.field}: ${e.message}`).join('; '), { errors: added.errors });

  // The expense is saved: from here on nothing may fail, or a retry would add it twice.
  let after: LedgerView;
  try {
    after = await d.expenses.view(session);
  } catch {
    const items = [added.item, ...before.items];
    const balances = computeBalances(items);
    after = { items, balances, transfers: settle(balances) };
  }
  const out = answer('added', { uri: added.uri, title: (added.item.current as Expense | null)?.title ?? title.trim() }, after);
  if (added.history === 'pending') out.historyNote = HISTORY_NOTE;
  return out;
}

export async function getBalance(d: ToolDeps, user: string, input: { group: string }): Promise<Balance | ToolError> {
  const opened = await openGroup(d, user, input.group);
  if ('ok' in opened) return opened;
  const { balance, transfers } = balanceOf(d, await d.expenses.view(opened.session), user);
  const known = await people(d, transfers.flatMap((t) => [t.from, t.to]));
  const ref = (did: string) => known.get(did) ?? { did };
  return {
    ok: true,
    group: opened.group,
    balance,
    transfers: transfers.map((t) => ({ from: ref(t.from), to: ref(t.to), amount: money(t.amount, t.currency) }))
  };
}
