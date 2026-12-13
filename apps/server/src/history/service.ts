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
import { ConsentRequired, StorageError } from '../storage/errors.ts';
import type { SqliteConfirmations } from '../storage/confirmations.ts';
import type { GroupInfo, HistoryStorage, PersonalSession } from '../storage/types.ts';
import { reportError } from '../telemetry/errors.ts';

const MAX_PREVIOUS = 20;
type Stamp = HistoryEntry['confirmedAt'];

export type Status = { mine: Pending | null; waiting: Did[] };

/** Copies of expenses into each person's private history, and who still has to confirm what. */
export class HistoryService {
  private readonly confirmations: SqliteConfirmations;
  private readonly history: HistoryStorage;
  private readonly now: () => string;
  /** Per person, the rows the PDS refused in this process: later batches leave them out. */
  private readonly refused = new Map<string, Set<string>>();
  /** Per person, the last record() queued: one at a time, so get, put and upsert never interleave (one server). */
  private readonly queues = new Map<string, Promise<void>>();

  constructor(confirmations: SqliteConfirmations, history: HistoryStorage, now: () => string = () => new Date().toISOString()) {
    this.confirmations = confirmations;
    this.history = history;
    this.now = now;
  }

  /** Writes the person's entry for the item as it stands now, then records which version they confirmed. */
  async record(p: PersonalSession, group: GroupInfo, item: LedgerItem): Promise<void> {
    const run = (this.queues.get(p.user) ?? Promise.resolve()).then(() => this.recordNow(p, group, item));
    const tail = run.catch(() => {});
    this.queues.set(p.user, tail);
    try {
      await run;
    } finally {
      if (this.queues.get(p.user) === tail) this.queues.delete(p.user);
    }
  }

  private async recordNow(p: PersonalSession, group: GroupInfo, item: LedgerItem): Promise<void> {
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
      // An earlier version they confirmed: edited since, or they were removed (or it deleted) and are back.
      const replaced = existing && (existing.status !== 'active' || existing.expense.cid !== item.versionCid);
      if (replaced) {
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

  /**
   * Writes up to `limit` seeded rows into the person's history. A row is written only while its expense is live,
   * the person takes part and it is still the version that was seeded; every other row is dropped, so each batch
   * makes progress (edited expenses then show up as unconfirmed). Rows of groups `load` can't open are left alone.
   * A row the PDS refuses (a 4xx other than consent, 401 or 429) is left in place, counted in `failed` and not selected again
   * in this process, so it can't block the rows after it. Any other failure stops the batch; `written` counts what
   * was saved before it, `processed` that plus the dropped rows.
   */
  async backfill(
    p: PersonalSession,
    groups: string[],
    load: (group: string) => Promise<{ info: GroupInfo; items: LedgerItem[] }>,
    limit = 10
  ): Promise<{ written: number; processed: number; failed: number; error?: unknown }> {
    const loaded = new Map<string, { info: GroupInfo; items: Map<string, LedgerItem> }>();
    const refused = this.refused.get(p.user) ?? new Set<string>();
    this.refused.set(p.user, refused);
    let written = 0;
    let dropped = 0;
    let failed = 0;
    try {
      for (const row of this.confirmations.notInHistory(p.user, limit, groups, [...refused])) {
        if (!loaded.has(row.group)) {
          const { info, items } = await load(row.group);
          loaded.set(row.group, { info, items: new Map(items.map((i) => [i.uri, i])) });
        }
        const { info, items } = loaded.get(row.group)!;
        const item = items.get(row.uri);
        const keep =
          item !== undefined &&
          item.kind === 'expense' &&
          !item.deleted &&
          item.versionCid === row.cid &&
          participants(item.current as Expense).includes(p.user as Did);
        if (!keep) {
          this.confirmations.remove(row.uri, p.user);
          dropped++;
          continue;
        }
        try {
          await this.record(p, info, item);
        } catch (error) {
          if (!isRefusal(error)) throw error;
          reportError('history.refused', error, { user: p.user, uri: row.uri }, 'warn');
          refused.add(row.uri);
          failed++;
          continue;
        }
        written++;
      }
    } catch (error) {
      if (error instanceof ConsentRequired) throw error;
      return { written, processed: written + dropped, failed, error };
    }
    return { written, processed: written + dropped, failed };
  }

  countNotInHistory(user: string): number {
    return this.confirmations.countNotInHistory(user);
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

/**
 * The PDS turning down this one record (4xx), as opposed to consent, an outage or the network. A 401 (the
 * session) and a 429 (rate limit) are about the person, not the row: they stop the batch like a 5xx.
 */
const isRefusal = (e: unknown) =>
  e instanceof StorageError &&
  !(e instanceof ConsentRequired) &&
  e.status >= 400 &&
  e.status < 500 &&
  e.status !== 401 &&
  e.status !== 429;

const nameOf = (g: GroupInfo) => {
  const name = g.displayName ?? g.handle;
  return name ? { name } : {};
};
