import type { at } from './lexicon/index.ts';
import { type Did, type Expense, type Payment, isConsistent } from './split.ts';

export type Revision = at.afterm.revision.Main;
export type LedgerRecord = Expense | Payment | Revision;

/** A ledger record as read from the space: its URI, CID and value. */
export type LedgerEntry = { uri: string; cid: string; record: LedgerRecord };

export type HistoryStep = {
  uri: string;
  /** The cid of the entry behind this step: the original's or the revision's. */
  cid: string;
  action: 'create' | 'update' | 'delete';
  createdBy: Did;
  createdAt: string;
  record: Expense | Payment | null;
};

export type LedgerItem = {
  kind: 'expense' | 'payment';
  uri: string;
  cid: string;
  /** The cid of the entry behind `current`: the latest revision's, or the original's. */
  versionCid: string;
  /** The content now: the latest revision's, or null when that's a delete. */
  current: Expense | Payment | null;
  deleted: boolean;
  createdBy: Did;
  createdAt: string;
  updatedAt: string;
  /** Oldest first: the original, then each revision. */
  history: HistoryStep[];
};

const kindOf = (r: LedgerRecord) =>
  r.$type === 'at.afterm.expense' ? 'expense' : r.$type === 'at.afterm.payment' ? 'payment' : null;

// Later createdAt wins; equal times fall back to the URI (a TID key), so
// every reader picks the same one.
const byTime = (x: { createdAt: string; uri: string }, y: { createdAt: string; uri: string }) =>
  x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : x.uri < y.uri ? -1 : x.uri > y.uri ? 1 : 0;

/**
 * Resolves each expense and payment's current state from its revisions. The
 * latest revision by createdAt wins; a delete hides the item. Revisions of
 * unknown subjects, of another kind, updates without content or breaking the
 * cross-field rules, and revisions dated in the future are ignored; so are
 * originals breaking those rules (another writer may have made them).
 * Newest item first.
 */
/** Revisions dated further ahead than this are ignored: they would pin an item's state. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

export function resolveLedger(entries: readonly LedgerEntry[], { now = new Date().toISOString() } = {}): LedgerItem[] {
  const latest = new Date(Date.parse(now) + CLOCK_SKEW_MS).toISOString();
  const items = new Map<string, LedgerItem>();
  for (const { uri, cid, record } of entries) {
    const kind = kindOf(record);
    if (!kind) continue;
    const r = record as Expense | Payment;
    if (!isConsistent(r)) continue;
    items.set(uri, {
      kind,
      uri,
      cid,
      versionCid: cid,
      current: r,
      deleted: false,
      createdBy: r.createdBy,
      createdAt: r.createdAt,
      updatedAt: r.createdAt,
      history: [{ uri, cid, action: 'create', createdBy: r.createdBy, createdAt: r.createdAt, record: r }]
    });
  }

  const revisions: HistoryStep[] = [];
  const subjects = new Map<HistoryStep, LedgerItem>();
  for (const { uri, cid, record } of entries) {
    if (record.$type !== 'at.afterm.revision') continue;
    const item = items.get(record.subject.uri);
    if (!item) continue;
    if (record.createdAt > latest) continue;
    const action = record.action;
    if (action !== 'update' && action !== 'delete') continue;
    let content: Expense | Payment | null = null;
    if (action === 'update') {
      const next = record.record as Expense | Payment | undefined;
      if (!next || kindOf(next) !== item.kind || !isConsistent(next)) continue;
      content = next;
    }
    const step: HistoryStep = {
      uri,
      cid,
      action: action as 'update' | 'delete',
      createdBy: record.createdBy,
      createdAt: record.createdAt,
      record: content
    };
    revisions.push(step);
    subjects.set(step, item);
  }

  revisions.sort(byTime);
  for (const step of revisions) {
    const item = subjects.get(step)!;
    item.history.push(step);
    item.current = step.record;
    item.versionCid = step.cid;
    item.deleted = step.action === 'delete';
    item.updatedAt = step.createdAt;
  }

  return [...items.values()].sort((x, y) => byTime(y, x));
}

/** The items that count now: not deleted. */
export function liveItems(items: readonly LedgerItem[]): LedgerItem[] {
  return items.filter((i) => !i.deleted && i.current);
}

/**
 * The currency of the newest item that has content, or 'EUR'; what the add form starts with.
 * Newest is first in `resolveLedger` order, by when the item was added rather than last edited,
 * and payments count. Deleted items have no content, so they are skipped.
 */
export function usualCurrency(items: readonly LedgerItem[]): string {
  return items.find((i) => i.current)?.current?.currency ?? 'EUR';
}
