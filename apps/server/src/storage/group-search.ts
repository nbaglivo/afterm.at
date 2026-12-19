import type { DatabaseSync } from 'node:sqlite';

/** `ask` until the person has answered, then `on` or `off`. */
export type SearchChoice = 'ask' | 'on' | 'off';

/** Whether each person agreed to have other group hosts searched for their groups, kept in the app's SQLite database. */
export class SqliteGroupSearch {
  private readonly db: DatabaseSync;
  private readonly now: () => string;

  constructor(db: DatabaseSync, now: () => string = () => new Date().toISOString()) {
    this.db = db;
    this.now = now;
  }

  get(user: string): SearchChoice {
    const r = this.db.prepare('SELECT enabled FROM group_search WHERE user_did = ?').get(user) as
      | { enabled: number }
      | undefined;
    if (!r) return 'ask';
    return r.enabled ? 'on' : 'off';
  }

  set(user: string, on: boolean): void {
    this.db
      .prepare('INSERT OR REPLACE INTO group_search (user_did, enabled, updated_at) VALUES (?, ?, ?)')
      .run(user, on ? 1 : 0, this.now());
  }
}
