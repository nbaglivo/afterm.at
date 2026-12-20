import type { DatabaseSync } from 'node:sqlite';

/** Who has seen the welcome screen, kept in the app's SQLite database. */
export class SqliteWelcome {
  private readonly db: DatabaseSync;
  private readonly now: () => string;

  constructor(db: DatabaseSync, now: () => string = () => new Date().toISOString()) {
    this.db = db;
    this.now = now;
  }

  seen(user: string): boolean {
    return this.db.prepare('SELECT 1 FROM welcome_seen WHERE user_did = ?').get(user) !== undefined;
  }

  /** Keeps the first date when the person has already seen it. */
  markSeen(user: string): void {
    this.db.prepare('INSERT OR IGNORE INTO welcome_seen (user_did, seen_at) VALUES (?, ?)').run(user, this.now());
  }
}
