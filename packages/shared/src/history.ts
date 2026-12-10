import type { at } from './lexicon/index.ts';
import type { LedgerItem } from './ledger.ts';
import { allocate, splitMembers, type Did, type Expense } from './split.ts';

export type HistoryEntry = at.afterm.historyEntry.Main;

export type Pending = 'unconfirmed' | 'changed' | 'removed';

export type ConfirmationRow = {
  group: string;
  uri: string;
  user: string;
  cid: string;
  historyUri: string | null;
  confirmedAt: string;
};

/** The payer plus everyone in the split, payer first, no duplicates. */
export function participants(e: Expense): Did[] {
  return [...new Set([e.paidBy, ...splitMembers(e.split)])];
}

/** What the person owes of the expense, in minor units; 0 when not in the split. */
export function shareOf(e: Expense, did: Did): number {
  return allocate(e.amount, e.split).find((s) => s.member === did)?.amount ?? 0;
}

/**
 * Whether a confirmation into the user's history is waiting: unconfirmed (never
 * confirmed), changed (confirmed an older version) or removed (confirmed, but
 * the expense was deleted or no longer involves them). Payments never are. Once they
 * have confirmed a version that left them out (acknowledged the removal), later
 * edits or a delete don't bring "removed" back.
 */
export function pendingStatus(item: LedgerItem, user: Did, row: ConfirmationRow | undefined): Pending | null {
  if (item.kind !== 'expense') return null;
  const involved = !item.deleted && item.current !== null && participants(item.current as Expense).includes(user);
  if (involved) {
    if (!row) return 'unconfirmed';
    return row.cid === item.versionCid ? null : 'changed';
  }
  if (!row || row.historyUri === null || row.cid === item.versionCid) return null;
  const confirmed = item.history.find((s) => s.cid === row.cid);
  if (confirmed && (confirmed.action === 'delete' || !confirmed.record || !participants(confirmed.record as Expense).includes(user))) {
    return null;
  }
  return 'removed';
}

/** The last path segment of a URI: the record key. */
export function historyKey(uri: string): string {
  return uri.slice(uri.lastIndexOf('/') + 1);
}
