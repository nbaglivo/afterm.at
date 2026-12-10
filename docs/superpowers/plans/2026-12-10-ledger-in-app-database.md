# Ledger in the App's Database Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move expenses, payments and revisions from the group's `at.afterm.ledger` space into a SQLite database run by the backend, carrying existing ledgers over, while groups, membership and sign-in stay on atproto.

**Architecture:** A new `LedgerStore` (`list`/`write` on a group session) replaces `GroupStorage.writeLedger`/`listLedger` in the routes. `SqliteLedger` stores entries in `node:sqlite`, and `MigratingLedger` wraps it, importing a group's old space once, on first use, through the old `listLedger` read. Membership lookups go through a 60-second cache. A nightly `VACUUM INTO` keeps 14 snapshots.

**Tech Stack:** Node 24+ `node:sqlite` (`DatabaseSync`), Hono, vitest, TypeScript run directly.

**Spec:** `docs/superpowers/specs/2026-12-10-ledger-in-app-database-design.md`

**Workspace:** all work happens in a git worktree on branch `ledger-db`, not on `main`.

## Global Constraints

- No new npm dependencies: SQLite is `node:sqlite`.
- Database file `$DATA_DIR/afterm.db`, WAL mode; backups in `$DATA_DIR/backups/afterm-YYYY-MM-DD.db`, 14 newest kept.
- Ledger rows are append-only: no `UPDATE` or `DELETE` on ledger rows, ever.
- `createdBy`/`createdAt` come from the session and server clock, never from the client.
- Carried-over entries keep their original `uri` and `cid` byte for byte.
- New uris: `at://<group DID>/<collection>/<tid>`, where tid is a 13-char sortable atproto-style TID; cid is a CIDv1 (raw codec 0x55, sha-256) of the record's JSON in base32 (`bafkrei…`). Both must pass the lexicon's at-uri and cid formats, since revisions point at them through a strongRef.
- Membership cache TTL: 60 seconds per (group, user), and per group for the member list.
- API responses and the web app don't change.
- The old ledger spaces are never written to or deleted.

## Review Focus

- **Two first requests for an unmigrated group at once** (group page and home summary load together): exactly one import, no duplicate rows. Pinned in Task 2.
- **Host read fails mid-import** (network blip on page 3 of `listRecords`): nothing is stored and the group isn't marked; the next request retries and gets everything. Pinned in Task 2.
- **A revision carried over whose subject was also carried over** still resolves to the right item after import (uris preserved). Pinned in Task 2.
- **A write to an unmigrated group** (someone adds an expense before anyone opened the group since the deploy) waits for the import and lands after the old entries. Pinned in Task 2.
- **An ejected member with a warm cache**: access is refused within 60 s, and right away for someone who left through the app. Pinned in Task 4.

---

### Task 1: SQLite ledger store

**Files:**
- Create: `apps/server/src/storage/ledger-db.ts`
- Test: `apps/server/src/storage/ledger-db.test.ts`

**Interfaces:**
- Produces:
  - `openDatabase(path: string): DatabaseSync`: opens the file (`':memory:'` allowed), sets WAL, applies the schema by `PRAGMA user_version` (version 1).
  - `class SqliteLedger { constructor(db: DatabaseSync, now?: () => string) }` with:
    - `list(group: string): LedgerEntry[]`: entries in insertion order.
    - `append(group: string, user: string, write: LedgerWrite): { uri: string; cid: string }`: stamps `createdBy`/`createdAt` (and inside a revision's `record`), validates against the lexicon with the same `recordParsers` `host.ts` uses (move it into `ledger-db.ts` and import it in `host.ts`), throws `StorageError(400, 'InvalidRecord')` when invalid.
    - `isMigrated(group: string): boolean`
    - `importEntries(group: string, entries: LedgerEntry[]): void`: in one transaction, inserts each entry with its own uri/cid (`INSERT OR IGNORE` on uri) and marks the group migrated.
    - `markMigrated(group: string): void`
  - `nextTid(): string`: monotonic, 13 chars, sorts by time.
- Schema: `ledger_entries(seq INTEGER PRIMARY KEY, group_did TEXT, uri TEXT UNIQUE, cid TEXT, collection TEXT, created_by TEXT, created_at TEXT, record TEXT)`, index on `group_did`; `migrated_groups(group_did TEXT PRIMARY KEY, migrated_at TEXT)`.

- [ ] **Step 1: Create the worktree** (superpowers:using-git-worktrees), branch `ledger-db`, then `npm install` and `npm test` to confirm a green baseline.
- [ ] **Step 2: Write failing tests** in `ledger-db.test.ts`, on `openDatabase(':memory:')`:
  - `append` then `list` returns the entry with `createdBy` = the user and `createdAt` = `now()`, uri matching `/^at:\/\/did:plc:group0+\/at\.afterm\.expense\/[a-z2-7]{13}$/`, cid matching `/^bafkrei[a-z2-7]{52}$/`, and an `update` revision whose subject is that uri and cid passes `append`.
  - A revision's nested `record` gets the same stamp.
  - An expense without `title` throws `StorageError` with `error === 'InvalidRecord'`.
  - `list` of another group is empty.
  - `importEntries` keeps uri and cid verbatim, marks the group migrated, and importing the same entries again adds nothing.
  - Reopening the same temp file gives the same entries (schema applied once).
  - 1000 calls to `nextTid()` are strictly increasing.
- [ ] **Step 3: Run** `npx vitest run apps/server/src/storage/ledger-db.test.ts`. Expected: FAIL, module not found. If vitest can't resolve `node:sqlite`, add it to `server.deps` externals in `vitest.config.ts`.
- [ ] **Step 4: Implement** `ledger-db.ts` to the interface above.
- [ ] **Step 5: Run** the same command. Expected: PASS.
- [ ] **Step 6: Commit** `feat: sqlite ledger store`.

### Task 2: Migrating ledger

**Files:**
- Create: `apps/server/src/storage/ledger.ts`
- Test: `apps/server/src/storage/ledger.test.ts`

**Interfaces:**
- Consumes: `SqliteLedger` (Task 1); `GroupSession`, `LedgerWrite` from `types.ts`.
- Produces:
  - `interface LedgerStore { list(s: GroupSession): Promise<LedgerEntry[]>; write(s: GroupSession, w: LedgerWrite): Promise<{ uri: string; cid: string }>; markNew(group: string): void }`
  - `interface LegacyLedgerReader { listLedger(s: GroupSession): Promise<LedgerEntry[]> }`
  - `class MigratingLedger implements LedgerStore { constructor(db: SqliteLedger, legacy: LegacyLedgerReader) }`: before any `list` or `write` on an unmigrated group, awaits one import per group (an in-memory `Map<string, Promise<void>>`, cleared when the import settles). The import calls `legacy.listLedger(s)` then `db.importEntries`.

- [ ] **Step 1: Write failing tests** with a fake `LegacyLedgerReader`:
  - The first `list` imports the legacy entries and returns them. A second `list` doesn't call the legacy reader again.
  - Two `list` calls started together call the legacy reader once, and the group then has exactly the legacy count of rows.
  - The legacy reader rejects: `list` rejects, `isMigrated` is false, and the next `list` retries and succeeds.
  - A carried-over expense plus its carried-over `update` revision: `resolveLedger(await list(s))` shows the updated title.
  - `write` on an unmigrated group imports first. The new entry comes after the legacy ones in `list`.
  - After `markNew(group)`, `list` never calls the legacy reader.
- [ ] **Step 2: Run** `npx vitest run apps/server/src/storage/ledger.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `ledger.ts`.
- [ ] **Step 4: Run** it again. Expected: PASS.
- [ ] **Step 5: Commit** `feat: ledger that carries over a group's space on first use`.

### Task 3: Routes on the new ledger

**Files:**
- Modify: `apps/server/src/storage/types.ts` (drop `writeLedger`/`listLedger` from `GroupStorage`; drop `LedgerWrite` stamping doc wording that mentions the space)
- Modify: `apps/server/src/storage/host.ts` (`HostStorage` also `implements LegacyLedgerReader`; remove `writeLedger`; `setupGroup` only sets the join policy, no `createSpace`)
- Modify: `apps/server/src/auth/scopes.ts` (drop `ledgerWritePermission` and the `manage=create` line from `groupScope`; keep `space:at.afterm.ledger?skey=self&action=read`)
- Modify: `apps/server/src/routes/app.ts` (`Deps` gains `ledger: LedgerStore`; `ledgerView` uses `ledger.list(s)`; `write` uses `ledger.write`; in `/oauth/group-callback`, `if (created) ledger.markNew(group)`)
- Modify: `apps/server/src/index.ts` (`openDatabase(join(config.dataDir, 'afterm.db'))`, build `MigratingLedger(new SqliteLedger(db), storage)`)
- Modify: `apps/server/src/routes/fakes.test-util.ts` (`MemoryStorage` keeps `listLedger` as the legacy reader, loses `writeLedger`)
- Tests: `apps/server/src/routes/app.test.ts`, `apps/server/src/storage/host.test.ts`, `apps/server/src/auth/*.test.ts`

**Interfaces:**
- Consumes: `LedgerStore`, `MigratingLedger`, `LegacyLedgerReader` (Task 2); `openDatabase`, `SqliteLedger` (Task 1).
- Route tests build `new MigratingLedger(new SqliteLedger(openDatabase(':memory:')), storage)`.

- [ ] **Step 1: Write failing tests** in `app.test.ts`:
  - Entries seeded in `storage.ledgers` before the first request show up in `GET /api/groups/:group`, and their history keeps the original `createdBy`.
  - `POST /expenses` stores the row in the database, not in `storage.ledgers`.
  - A group created through `/oauth/group-callback` never calls `storage.listLedger`.
  - Existing tests for edit, delete, history, balances and summary pass unchanged.
- [ ] **Step 2: Update host tests**: `setupGroup` makes no `createSpace` call. `listLedger` tests stay.
- [ ] **Step 3: Run** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 4: Make the changes** listed under Files.
- [ ] **Step 5: Run** `npm test && npm run typecheck`. Expected: PASS, no type errors.
- [ ] **Step 6: Commit** `feat: serve the ledger from the app's database`.

### Task 4: Membership cache

**Files:**
- Create: `apps/server/src/storage/cached.ts`
- Test: `apps/server/src/storage/cached.test.ts`
- Modify: `apps/server/src/index.ts`, `apps/server/src/routes/app.ts` (`/api/leave/:group` calls `forget`)

**Interfaces:**
- Produces: `class CachedDirectory implements GroupStorage & LegacyLedgerReader { constructor(inner: GroupStorage & LegacyLedgerReader, ttlMs = 60_000, now = Date.now); forget(group: string, user: string): void }`. Caches `membership` per `group|user` and `members` per group. Every other method passes straight through. Rejections aren't cached. `forget` drops that user's entry and the group's member list.
- `createApp` `Deps.storage` becomes `GroupStorage & { forget?(group: string, user: string): void }`.

- [ ] **Step 1: Write failing tests** with a counting fake and a controllable clock:
  - Two `membership` calls within 60 s hit the inner store once. At 60 001 ms it hits again.
  - The inner store is changed so the user is no longer a member, and the clock moves 61 s: `membership` returns null.
  - After `forget(group, user)`, the next `membership` and `members` hit the inner store.
  - A rejected `membership` isn't cached.
  - In `app.test.ts`: after `POST /api/leave/:group`, `GET /api/groups/:group` for that user is `403 NotAMember` right away.
- [ ] **Step 2: Run** `npx vitest run apps/server/src/storage/cached.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `cached.ts`, wrap `HostStorage` in `index.ts`, call `storage.forget?.(group, user)` after `leaveGroup`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: cache group membership for a minute`.

### Task 5: Nightly backups

**Files:**
- Create: `apps/server/src/storage/backup.ts`
- Test: `apps/server/src/storage/backup.test.ts`
- Modify: `apps/server/src/index.ts`

**Interfaces:**
- Produces:
  - `backupDatabase(db: DatabaseSync, dir: string, date: Date, keep = 14): string`: creates `dir`, runs `VACUUM INTO` to `afterm-YYYY-MM-DD.db` (UTC date) unless that file exists, deletes `afterm-*.db` beyond the `keep` newest by name, and returns the path.
  - `scheduleBackups(db: DatabaseSync, dir: string): NodeJS.Timeout`: runs once at start, then every hour (the file-exists check makes it daily). The timer is `unref`'d, and errors are logged with `console.error`, never thrown.

- [ ] **Step 1: Write failing tests** in a temp dir:
  - A backup opens with `openDatabase` and has the same `list` as the source.
  - Running twice on the same date makes one file.
  - After 16 dated runs, only the 14 newest files remain.
- [ ] **Step 2: Run** `npx vitest run apps/server/src/storage/backup.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `backup.ts` and call `scheduleBackups(db, join(config.dataDir, 'backups'))` in `index.ts`.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: nightly database backups, 14 kept`.

### Task 6: Docs and stats

**Files:**
- Modify: `README.md` (the intro says the ledger lives in the backend's SQLite database; `DATA_DIR` row now covers OAuth state, `afterm.db` and `backups/`)
- Modify: `apps/server/src/storage/README.md` (new opening section: the ledger is in `afterm.db`; the ledger space is read only once per group, to carry it over)
- Modify: `deploy/README.md` ("Operating it": what's in `/var/lib/afterm`, how to restore: stop `server`, copy a snapshot over `afterm.db`, remove `afterm.db-wal` and `afterm.db-shm`, start)
- Modify: `deploy/stats.sh` (activity per group counted from `$AFTERM_DATA/afterm.db` `ledger_entries`, opened read-only, and the group host's `space_record` counts kept for groups not yet migrated)

- [ ] **Step 1: Make the edits.**
- [ ] **Step 2: Check the script** with `bash -n deploy/stats.sh`. Expected: no output.
- [ ] **Step 3: Run the end-to-end check** in `docs/e2e.md` against `just dev` if a host is available: an existing group's expenses appear after the upgrade, and a new expense survives a server restart. If no host is available, say so in the hand-off.
- [ ] **Step 4: Commit** `docs: where the ledger lives now, backups and restore`.
