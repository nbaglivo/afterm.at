import type { LedgerEntry } from '@afterm.at/shared';
import { StorageError } from './errors.ts';
import type { SqliteLedger } from './ledger-db.ts';
import type { GroupSession, LedgerWrite } from './types.ts';

/** Where the routes read and write a group's ledger. */
export interface LedgerStore {
  list(s: GroupSession): Promise<LedgerEntry[]>;
  write(s: GroupSession, w: LedgerWrite): Promise<{ uri: string; cid: string }>;
  /** Marks a group with nothing to carry over, such as one just created. */
  markNew(group: string): void;
}

/** Reads a group's ledger from its old atproto space. */
export interface LegacyLedgerReader {
  listLedger(s: GroupSession): Promise<LedgerEntry[]>;
}

/**
 * True when the old ledger space was never there, as for a group from another host. Only the
 * host's own codes count: a bare 404 may be a proxy or a route, and would skip the import for good.
 */
export function isMissingSpace(e: unknown): boolean {
  return e instanceof StorageError && (e.error === 'SpaceNotFound' || e.error === 'RecordNotFound');
}

/** The SQLite ledger, which copies a group's old space in once, on its first list or write. */
export class MigratingLedger implements LedgerStore {
  private readonly db: SqliteLedger;
  private readonly legacy: LegacyLedgerReader;
  private readonly importing = new Map<string, Promise<void>>();

  constructor(db: SqliteLedger, legacy: LegacyLedgerReader) {
    this.db = db;
    this.legacy = legacy;
  }

  async list(s: GroupSession): Promise<LedgerEntry[]> {
    await this.migrate(s);
    return this.db.list(s.group);
  }

  async write(s: GroupSession, w: LedgerWrite): Promise<{ uri: string; cid: string }> {
    await this.migrate(s);
    return this.db.append(s.group, s.user, w);
  }

  markNew(group: string): void {
    this.db.markMigrated(group);
  }

  /** Concurrent callers share one import; a failed one is forgotten so the next call retries. */
  private async migrate(s: GroupSession): Promise<void> {
    if (this.db.isMigrated(s.group)) return;
    let pending = this.importing.get(s.group);
    if (!pending) {
      pending = this.legacy
        .listLedger(s)
        .then(
          (entries) => this.db.importEntries(s.group, entries),
          (e: unknown) => {
            if (!isMissingSpace(e)) throw e;
            this.db.markMigrated(s.group);
          }
        )
        .finally(() => this.importing.delete(s.group));
      this.importing.set(s.group, pending);
    }
    await pending;
  }
}
