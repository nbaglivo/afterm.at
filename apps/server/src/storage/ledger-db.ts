import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { LedgerEntry } from '@afterm.at/shared';
import { at } from '@afterm.at/shared/lexicon';
import { seedConfirmations } from './confirmations.ts';
import { StorageError } from './errors.ts';
import type { LedgerWrite } from './types.ts';

/** The lexicon validators for each ledger collection. */
export const recordParsers: Record<string, (v: unknown) => { success: boolean }> = {
  'at.afterm.expense': (v) => at.afterm.expense.$safeParse(v),
  'at.afterm.payment': (v) => at.afterm.payment.$safeParse(v),
  'at.afterm.revision': (v) => at.afterm.revision.$safeParse(v)
};


/** Opens the app database (`':memory:'` allowed), in WAL mode, with the schema applied by `user_version`. */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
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
      PRAGMA user_version = 1;
      COMMIT;
    `);
  }
  if (version < 2) {
    db.exec('BEGIN');
    try {
      db.exec(`
        CREATE TABLE confirmations (
          group_did TEXT NOT NULL,
          uri TEXT NOT NULL,
          user_did TEXT NOT NULL,
          cid TEXT NOT NULL,
          history_uri TEXT,
          confirmed_at TEXT NOT NULL,
          PRIMARY KEY (uri, user_did)
        );
        CREATE INDEX confirmations_group ON confirmations (group_did);
        CREATE INDEX confirmations_pending_history ON confirmations (user_did) WHERE history_uri IS NULL;
      `);
      const now = new Date().toISOString();
      const groups = db.prepare('SELECT DISTINCT group_did FROM ledger_entries').all() as { group_did: string }[];
      for (const { group_did: group } of groups) {
        const rows = db
          .prepare('SELECT uri, cid, record FROM ledger_entries WHERE group_did = ? ORDER BY seq')
          .all(group) as { uri: string; cid: string; record: string }[];
        seedConfirmations(
          db,
          group,
          rows.map((r) => ({ uri: r.uri, cid: r.cid, record: JSON.parse(r.record) })),
          now
        );
      }
      db.exec('PRAGMA user_version = 2');
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  if (version < 3) {
    db.exec('BEGIN');
    try {
      db.exec(`
        CREATE TABLE oauth_clients (
          client_id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          redirect_uris TEXT NOT NULL,
          secret_hash TEXT,
          created_at TEXT NOT NULL,
          fetched_at TEXT,
          approved_at TEXT
        );
        CREATE TABLE oauth_requests (
          id TEXT PRIMARY KEY,
          client_id TEXT NOT NULL,
          redirect_uri TEXT NOT NULL,
          state TEXT,
          code_challenge TEXT NOT NULL,
          resource TEXT NOT NULL,
          scope TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE TABLE oauth_codes (
          code_hash TEXT PRIMARY KEY,
          user_did TEXT NOT NULL,
          client_id TEXT NOT NULL,
          redirect_uri TEXT NOT NULL,
          state TEXT,
          code_challenge TEXT NOT NULL,
          resource TEXT NOT NULL,
          scope TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE TABLE oauth_connections (
          id TEXT PRIMARY KEY,
          user_did TEXT NOT NULL,
          client_id TEXT NOT NULL,
          client_name TEXT NOT NULL,
          client_kind TEXT NOT NULL,
          redirect_host TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_used_at TEXT
        );
        CREATE INDEX oauth_connections_user ON oauth_connections (user_did);
        CREATE TABLE oauth_tokens (
          token_hash TEXT PRIMARY KEY,
          connection_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          resource TEXT NOT NULL,
          scope TEXT NOT NULL,
          expires_at INTEGER,
          rotated_at INTEGER
        );
        CREATE INDEX oauth_tokens_connection ON oauth_tokens (connection_id);
      `);
      db.exec('PRAGMA user_version = 3');
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  if (version < 4) {
    db.exec('BEGIN');
    try {
      db.exec(`
        CREATE TABLE group_search (
          user_did TEXT PRIMARY KEY,
          enabled INTEGER NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE welcome_seen (
          user_did TEXT PRIMARY KEY,
          seen_at TEXT NOT NULL
        );
      `);
      db.exec('PRAGMA user_version = 4');
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  if (version < 5) {
    db.exec('BEGIN');
    try {
      db.exec(`
        CREATE TABLE groups_to_set_up (
          group_did TEXT PRIMARY KEY,
          created_at TEXT NOT NULL
        );
      `);
      db.exec('PRAGMA user_version = 5');
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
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

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** A CIDv1 (raw codec, sha-256) of the bytes, as multibase base32 lowercase: `bafkrei...`. */
function rawCid(content: string): string {
  const bytes = Buffer.concat([
    Buffer.from([0x01, 0x55, 0x12, 0x20]),
    createHash('sha256').update(content).digest()
  ]);
  let out = 'b';
  let bits = 0;
  let value = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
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
    const uri = `at://${group}/${write.$type}/${nextTid()}`;
    const cid = rawCid(JSON.stringify(record));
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
      seedConfirmations(this.db, group, entries, this.now());
      this.markMigrated(group);
      this.db.exec('COMMIT');
    } catch (e) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // SQLite may have rolled back already; keep the original error
      }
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
