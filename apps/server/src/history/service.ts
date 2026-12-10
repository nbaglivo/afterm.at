import {
  type Did,
  type Expense,
  type HistoryEntry,
  type LedgerItem,
  type Pending,
  historyKey,
  participants,
  pendingStatus,
  shareOf
} from '@aftermath/shared';
import type { SqliteConfirmations } from '../storage/confirmations.ts';
import type { GroupInfo, HistoryStorage, PersonalSession } from '../storage/types.ts';

const MAX_PREVIOUS = 20;
type Stamp = HistoryEntry['confirmedAt'];

export type Status = { mine: Pending | null; waiting: Did[] };

/** Copies of expenses into each person's private history, and who still has to confirm what. */
export class HistoryService {
  private readonly confirmations: SqliteConfirmations;
  private readonly history: HistoryStorage;
  private readonly now: () => string;

  constructor(confirmations: SqliteConfirmations, history: HistoryStorage, now: () => string = () => new Date().toISOString()) {
    this.confirmations = confirmations;
    this.history = history;
    this.now = now;
  }

  /** Writes the person's entry for the item as it stands now, then records which version they confirmed. */
  async record(p: PersonalSession, group: GroupInfo, item: LedgerItem): Promise<void> {
    const confirmedAt = this.now() as Stamp;
    const rkey = historyKey(item.uri);
    const existing = await this.history.get(p, rkey);
    const expense = item.current as Expense | null;
    const mine = !item.deleted && expense !== null && participants(expense).includes(p.user as Did);

    let historyUri: string | null = null;
    if (mine) {
      const entry: HistoryEntry = {
        $type: 'at.afterm.historyEntry',
        title: expense.title,
        ...(expense.description ? { description: expense.description } : {}),
        amount: expense.amount,
        currency: expense.currency,
        paidBy: expense.paidBy,
        myShare: shareOf(expense, p.user as Did),
        group: { did: group.did as Did, ...nameOf(group) },
        expense: { uri: item.uri as HistoryEntry['expense']['uri'], cid: item.versionCid },
        addedBy: item.createdBy,
        expenseDate: item.createdAt as Stamp,
        confirmedAt,
        status: 'active'
      };
      const previous = [...(existing?.previous ?? [])];
      if (existing && existing.status === 'active' && existing.expense.cid !== item.versionCid) {
        previous.unshift({
          title: existing.title,
          amount: existing.amount,
          currency: existing.currency,
          paidBy: existing.paidBy,
          myShare: existing.myShare,
          confirmedAt: existing.confirmedAt
        });
      }
      if (previous.length) entry.previous = previous.slice(0, MAX_PREVIOUS);
      historyUri = await this.history.put(p, rkey, entry);
    } else if (existing) {
      historyUri = await this.history.put(p, rkey, {
        ...existing,
        status: item.deleted ? 'deleted' : 'removedMe',
        confirmedAt
      });
    }
    this.confirmations.upsert({
      group: group.did,
      uri: item.uri,
      user: p.user,
      cid: item.versionCid,
      historyUri,
      confirmedAt
    });
  }

  rowOf(uri: string, user: Did) {
    return this.confirmations.get(uri, user);
  }

  /** For each expense: what is pending for the user, and who else still has to confirm. */
  status(group: string, items: LedgerItem[], user: Did): Record<string, Status> {
    const rows = this.confirmations.forGroup(group);
    const out: Record<string, Status> = {};
    for (const item of items) {
      if (item.kind !== 'expense') continue;
      const byUser = rows.get(item.uri);
      const waiting = item.deleted || !item.current
        ? []
        : participants(item.current as Expense).filter((d) => {
            const s = pendingStatus(item, d, byUser?.get(d));
            return s === 'unconfirmed' || s === 'changed';
          });
      out[item.uri] = { mine: pendingStatus(item, user, byUser?.get(user)), waiting };
    }
    return out;
  }

  pendingCount(group: string, items: LedgerItem[], user: Did): number {
    return Object.values(this.status(group, items, user)).filter((s) => s.mine !== null).length;
  }
}

const nameOf = (g: GroupInfo) => {
  const name = g.displayName ?? g.handle;
  return name ? { name } : {};
};
