import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { LedgerEntry } from '@aftermath/shared';
import { at } from '@aftermath/shared/lexicon';
import { StorageError } from './errors.ts';
import type { LedgerWrite } from './types.ts';

/** The lexicon validators for each ledger collection. */
export const recordParsers: Record<string, (v: unknown) => { success: boolean }> = {
  'at.afterm.expense': (v) => at.afterm.expense.$safeParse(v),
  'at.afterm.payment': (v) => at.afterm.payment.$safeParse(v),
  'at.afterm.revision': (v) => at.afterm.revision.$safeParse(v)
};

const SCHEMA_VERSION = 1;

/** Opens the app database (`':memory:'` allowed), in WAL mode, with the schema applied by `user_version`. */
export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (version < 1) {
    db.exec(`
      BEGIN;
      CREATE TABLE ledger_entries (
        seq INTEGER PRIMARY KEY,
        group_did TEXT NOT NULL,
        uri TEXT NOT NULL UNIQUE,
        cid TEXT NOT NULL,
        collection TEXT NOT NULL,
        created_by TEXT,
        created_at TEXT,
        record TEXT NOT NULL
      );
      CREATE INDEX ledger_entries_group ON ledger_entries (group_did);
      CREATE TABLE migrated_groups (
        group_did TEXT PRIMARY KEY,
        migrated_at TEXT NOT NULL
      );
      PRAGMA user_version = ${SCHEMA_VERSION};
      COMMIT;
    `);
  }
  return db;
}

const TID_ALPHABET = '234567abcdefghijklmnopqrstuvwxyz';
let lastTid = 0n;

/** An atproto TID: 13 base32-sortable characters of microseconds since the epoch, strictly increasing within the process. */
export function nextTid(): string {
  let t = BigInt(Date.now()) * 1000n;
  if (t <= lastTid) t = lastTid + 1n;
  lastTid = t;
  let out = '';
  for (let i = 0; i < 13; i++) {
    out = TID_ALPHABET[Number(t & 31n)] + out;
    t >>= 5n;
  }
  return out;
}

/** A group's ledger kept in the app's SQLite database. */
export class SqliteLedger {
  private readonly db: DatabaseSync;
  private readonly now: () => string;

  constructor(db: DatabaseSync, now: () => string = () => new Date().toISOString()) {
    this.db = db;
    this.now = now;
  }

  /** The group's entries, oldest first. */
  list(group: string): LedgerEntry[] {
    const rows = this.db
      .prepare('SELECT uri, cid, record FROM ledger_entries WHERE group_did = ? ORDER BY seq')
      .all(group) as { uri: string; cid: string; record: string }[];
    return rows.map((r) => ({ uri: r.uri, cid: r.cid, record: JSON.parse(r.record) }));
  }

  /** Stamps createdBy/createdAt from the session, validates against the lexicon, and stores it. */
  append(group: string, user: string, write: LedgerWrite): { uri: string; cid: string } {
    const stamp = { createdBy: user, createdAt: this.now() };
    const record: Record<string, unknown> = { ...write, ...stamp };
    if (write.$type === 'at.afterm.revision' && write.record) record.record = { ...write.record, ...stamp };
    // Listing drops what fails the lexicon, so never store it.
    if (!recordParsers[write.$type]?.(record).success) {
      throw new StorageError(400, 'InvalidRecord', 'The record does not match its lexicon');
    }
    const json = JSON.stringify(record);
    const uri = `afterm:${group}/${write.$type}/${nextTid()}`;
    const cid = `sha256-${createHash('sha256').update(json).digest('hex')}`;
    this.insert(group, { uri, cid, record: record as LedgerEntry['record'] });
    return { uri, cid };
  }

  isMigrated(group: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM migrated_groups WHERE group_did = ?').get(group);
  }

  markMigrated(group: string): void {
    this.db
      .prepare('INSERT OR IGNORE INTO migrated_groups (group_did, migrated_at) VALUES (?, ?)')
      .run(group, this.now());
  }

  /** Copies entries in with their own uri and cid, once each, and marks the group migrated, in one transaction. */
  importEntries(group: string, entries: LedgerEntry[]): void {
    this.db.exec('BEGIN');
    try {
      for (const e of entries) this.insert(group, e, true);
      this.markMigrated(group);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  private insert(group: string, { uri, cid, record }: LedgerEntry, ignoreDuplicate = false) {
    const r = record as { $type: string; createdBy?: string; createdAt?: string };
    this.db
      .prepare(
        `INSERT ${ignoreDuplicate ? 'OR IGNORE ' : ''}INTO ledger_entries
           (group_did, uri, cid, collection, created_by, created_at, record) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(group, uri, cid, r.$type, r.createdBy ?? null, r.createdAt ?? null, JSON.stringify(record));
  }
}
