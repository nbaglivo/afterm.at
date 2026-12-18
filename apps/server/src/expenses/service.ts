import {
  type Balances,
  type Expense,
  type ExpenseDraft,
  type FieldError,
  type LedgerItem,
  type PaymentDraft,
  type Transfer,
  buildExpense,
  computeBalances,
  resolveLedger,
  settle,
  splitMembers
} from '@afterm.at/shared';
import type { AuthService } from '../auth/oauth.ts';
import type { HistoryService } from '../history/service.ts';
import type { LedgerStore } from '../storage/ledger.ts';
import type { GroupSession, GroupStorage, LedgerWrite, Member } from '../storage/types.ts';
import { reportError } from '../telemetry/errors.ts';
import { log } from '../telemetry/log.ts';
import { historyWriteFailures } from '../telemetry/metrics.ts';
import { markSensitive } from '../telemetry/redact.ts';

export type Opened = { ok: true; session: GroupSession; member: Member } | { ok: false; error: 'NotConnected' | 'NotAMember' };
export type LedgerView = { items: LedgerItem[]; balances: Balances; transfers: Transfer[] };
export type HistoryOutcome = 'written' | 'pending' | 'notInvolved';
export type Added =
  | { ok: true; uri: string; cid: string; item: LedgerItem; history: HistoryOutcome }
  | { ok: false; errors: FieldError[] };
export type ExpenseDeps = { auth: AuthService; storage: GroupStorage; ledger: LedgerStore; history: HistoryService; historyTimeoutMs: number };

/** The stamp comes from the ledger when it stores the record, never from the writer. */
export const stripStamp = <T extends { createdBy?: unknown; createdAt?: unknown }>({ createdBy, createdAt, ...rest }: T) => rest;

/** The split's shape, before buildExpense looks inside it. */
export const validSplit = (split: any) =>
  (split?.$type === 'at.afterm.expense#equal' && Array.isArray(split.participants)) ||
  ((split?.$type === 'at.afterm.expense#percent' || split?.$type === 'at.afterm.expense#absolute') &&
    Array.isArray(split.shares) &&
    split.shares.every((s: any) => s && typeof s === 'object'));

/** Keeps what a member typed out of logs and traces: errors that echo the draft get it redacted. */
export function markDraftSensitive(draft: ExpenseDraft): void {
  const split = draft.split as { shares?: { amount?: unknown }[] } | undefined;
  const shares = Array.isArray(split?.shares) ? split.shares.map((x) => x?.amount) : [];
  markSensitive(draft.title, draft.title?.trim(), draft.description, draft.amount as string | number, ...(shares as (string | number)[]));
}

/** The same for a payment: its amount and note never reach logs or traces. */
export function markPaymentSensitive(draft: PaymentDraft): void {
  markSensitive(draft.amount, draft.note);
}

/** An expense as it was just written, for when the ledger can't be read back. */
const writtenItem = (uri: string, cid: string, record: Expense): LedgerItem => ({
  kind: 'expense',
  uri,
  cid,
  versionCid: cid,
  current: record,
  deleted: false,
  createdBy: record.createdBy,
  createdAt: record.createdAt,
  updatedAt: record.createdAt,
  history: [{ uri, cid, action: 'create', createdBy: record.createdBy, createdAt: record.createdAt, record }]
});

/** A group's ledger as members see it, and adding to it: what the REST routes and the MCP tools share. */
export function createExpenses({ auth, storage, ledger, history, historyTimeoutMs }: ExpenseDeps) {
  /** The user's own group session, and a membership behind it. A confirmation is never enough. */
  async function open(user: string, group: string): Promise<Opened> {
    const agent = await auth.groupAgent(user, group);
    if (!agent) return { ok: false, error: 'NotConnected' };
    const session = { agent, group, user };
    const member = await storage.membership(session);
    if (!member) return { ok: false, error: 'NotAMember' };
    return { ok: true, session, member };
  }

  async function view(s: GroupSession): Promise<LedgerView> {
    const items = resolveLedger(await ledger.list(s));
    const balances = computeBalances(items);
    return { items, balances, transfers: settle(balances) };
  }

  const memberDids = async (s: GroupSession) => (await storage.members(s)).map((m) => m.did);

  /** Who writes, when, and who may appear in the record: the members plus `extra`. */
  const author = async (s: GroupSession, extra: Iterable<string> = []) => ({
    createdBy: s.user,
    createdAt: new Date().toISOString(),
    members: [...new Set([...(await memberDids(s)), ...extra])]
  });

  async function findItem(s: GroupSession, uri: unknown) {
    const { items } = await view(s);
    return typeof uri === 'string' ? items.find((i) => i.uri === uri) : undefined;
  }

  // Payer or split member of this version or any earlier one; writing a revision doesn't count.
  function tookPart(item: LedgerItem, user: string): boolean {
    return item.history.some((step) => {
      const r: any = step.record;
      return r?.$type === 'at.afterm.expense' && [r.paidBy, ...splitMembers(r.split)].includes(user);
    });
  }

  // After a ledger write: the writer's own history entry, when they take part.
  // Never throws: the ledger answer never depends on it.
  async function recordHistory(s: GroupSession, found: LedgerItem | undefined | Promise<LedgerItem | undefined>): Promise<HistoryOutcome> {
    try {
      const item = await found;
      if (!item || item.kind !== 'expense' || !tookPart(item, s.user)) return 'notInvolved';
      const agent = await auth.personalAgent(s.user);
      if (!agent) return 'pending';
      await history.record({ agent, user: s.user }, await storage.groupInfo(s), item);
      return 'written';
    } catch (e) {
      historyWriteFailures.add(1);
      reportError('history.write', e, { user: s.user }, 'warn');
      return 'pending';
    }
  }

  // A slow PDS never holds up the ledger answer: past the timeout the entry finishes in the background.
  async function boundedHistory(s: GroupSession, running: Promise<HistoryOutcome>): Promise<HistoryOutcome> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const outcome = await Promise.race([
      running,
      new Promise<null>((resolve) => {
        timer = setTimeout(resolve, historyTimeoutMs, null);
      })
    ]);
    clearTimeout(timer);
    if (outcome === null) log.warn('history.timeout', { user: s.user, timeoutMs: historyTimeoutMs });
    return outcome ?? 'pending';
  }

  /** Writes to the ledger, then the writer's history entry for `itemUri` (the new record's when left out; none when null). */
  async function write(s: GroupSession, record: LedgerWrite, itemUri?: string | null) {
    const out = await ledger.write(s, record);
    const outcome: HistoryOutcome =
      itemUri === null ? 'notInvolved' : await boundedHistory(s, recordHistory(s, findItem(s, itemUri ?? out.uri)));
    return { ...out, history: outcome };
  }

  // Once the ledger holds the expense, nothing may turn it into an error: a client
  // retrying on one would add it twice. A failed read-back gives the item as written.
  async function addExpense(s: GroupSession, draft: ExpenseDraft): Promise<Added> {
    markDraftSensitive(draft);
    if (!validSplit(draft.split)) return { ok: false, errors: [{ field: 'split', code: 'InvalidSplit', message: 'Invalid split' }] };
    const built = buildExpense(draft, await author(s));
    if (!built.ok) return { ok: false, errors: built.errors };
    const { uri, cid } = await ledger.write(s, stripStamp(built.record));
    try {
      const item = await findItem(s, uri);
      if (item) return { ok: true, uri, cid, item, history: await boundedHistory(s, recordHistory(s, item)) };
      log.warn('expense.readback-missing', { uri, group: s.group });
    } catch (e) {
      reportError('expense.readback', e, { uri, group: s.group }, 'warn');
    }
    return { ok: true, uri, cid, item: writtenItem(uri, cid, built.record), history: 'pending' };
  }

  /** The user's net per currency (positive is owed, negative owes) and the transfers they're in. */
  function balanceOf(v: LedgerView, user: string): { balance: Record<string, number>; transfers: Transfer[] } {
    const balance: Record<string, number> = {};
    for (const [currency, book] of Object.entries(v.balances)) if (book[user]) balance[currency] = book[user];
    return { balance, transfers: v.transfers.filter((t) => t.from === user || t.to === user) };
  }

  return { open, view, memberDids, addExpense, balanceOf, author, findItem, write };
}

export type Expenses = ReturnType<typeof createExpenses>;
