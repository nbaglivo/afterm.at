import type { DatabaseSync } from 'node:sqlite';

/**
 * The groups created through Afterm whose first setup isn't done yet, kept in the app's SQLite
 * database, so that any admin's next connect still sets them up.
 */
export class SqlitePendingSetup {
  private readonly db: DatabaseSync;
  private readonly now: () => string;

  constructor(db: DatabaseSync, now: () => string = () => new Date().toISOString()) {
    this.db = db;
    this.now = now;
  }

  has(group: string): boolean {
    return this.db.prepare('SELECT 1 FROM groups_to_set_up WHERE group_did = ?').get(group) !== undefined;
  }

  /** Keeps the first date when the group is already marked. */
  mark(group: string): void {
    this.db.prepare('INSERT OR IGNORE INTO groups_to_set_up (group_did, created_at) VALUES (?, ?)').run(group, this.now());
  }

  done(group: string): void {
    this.db.prepare('DELETE FROM groups_to_set_up WHERE group_did = ?').run(group);
  }
}
