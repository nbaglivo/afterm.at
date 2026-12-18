import type { DatabaseSync } from 'node:sqlite';
import { type ConfirmationRow, type Expense, type LedgerEntry, liveItems, participants, resolveLedger } from '@afterm.at/shared';

type Row = {
  group_did: string;
  uri: string;
  user_did: string;
  cid: string;
  history_uri: string | null;
  confirmed_at: string;
};

const toRow = (r: Row): ConfirmationRow => ({
  group: r.group_did,
  uri: r.uri,
  user: r.user_did,
  cid: r.cid,
  historyUri: r.history_uri,
  confirmedAt: r.confirmed_at
});

/** Who confirmed which version of each expense, kept in the app's SQLite database. */
export class SqliteConfirmations {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** The group's rows, keyed by expense uri, then user. */
  forGroup(group: string): Map<string, Map<string, ConfirmationRow>> {
    const rows = this.db.prepare('SELECT * FROM confirmations WHERE group_did = ?').all(group) as Row[];
    const out = new Map<string, Map<string, ConfirmationRow>>();
    for (const r of rows) {
      const byUser = out.get(r.uri) ?? new Map<string, ConfirmationRow>();
      byUser.set(r.user_did, toRow(r));
      out.set(r.uri, byUser);
    }
    return out;
  }

  get(uri: string, user: string): ConfirmationRow | undefined {
    const r = this.db.prepare('SELECT * FROM confirmations WHERE uri = ? AND user_did = ?').get(uri, user) as
      | Row
      | undefined;
    return r && toRow(r);
  }

  upsert(row: ConfirmationRow): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO confirmations (group_did, uri, user_did, cid, history_uri, confirmed_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(row.group, row.uri, row.user, row.cid, row.historyUri, row.confirmedAt);
  }

  remove(uri: string, user: string): void {
    this.db.prepare('DELETE FROM confirmations WHERE uri = ? AND user_did = ?').run(uri, user);
  }

  /** The user's confirmations not yet written to their history, oldest first; `groups` limits them to those groups. */
  notInHistory(user: string, limit: number, groups?: string[], skip: string[] = []): ConfirmationRow[] {
    if (groups && !groups.length) return [];
    const only = groups ? ` AND group_did IN (${groups.map(() => '?').join(', ')})` : '';
    const not = skip.length ? ` AND uri NOT IN (${skip.map(() => '?').join(', ')})` : '';
    const rows = this.db
      .prepare(
        `SELECT * FROM confirmations WHERE user_did = ? AND history_uri IS NULL${only}${not} ORDER BY confirmed_at, uri LIMIT ?`
      )
      .all(user, ...(groups ?? []), ...skip, limit) as Row[];
    return rows.map(toRow);
  }

  countNotInHistory(user: string): number {
    const r = this.db
      .prepare('SELECT COUNT(*) AS n FROM confirmations WHERE user_did = ? AND history_uri IS NULL')
      .get(user) as { n: number };
    return r.n;
  }
}

/** Marks every participant of every live expense as having confirmed its current version, so nothing starts out pending. */
export function seedConfirmations(db: DatabaseSync, group: string, entries: LedgerEntry[], now: string): void {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO confirmations (group_did, uri, user_did, cid, history_uri, confirmed_at)
     VALUES (?, ?, ?, ?, NULL, ?)`
  );
  for (const item of liveItems(resolveLedger(entries))) {
    if (item.kind !== 'expense') continue;
    for (const user of participants(item.current as Expense)) insert.run(group, item.uri, user, item.versionCid, now);
  }
}
