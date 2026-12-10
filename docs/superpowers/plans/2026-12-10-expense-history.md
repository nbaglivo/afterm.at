# Personal Expense History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each participant confirms an expense, and confirming writes a copy into a private history space on their own PDS. Confirmation status lives in the app's SQLite database.

**Architecture:**
- A pure module in `@aftermath/shared` works out participants, shares, the current version and pending status.
- A SQLite table holds confirmations.
- A small PDS adapter writes `at.afterm.historyEntry` records into a `com.atproto.personalspace.policy` space.
- One server service ties these together and is called from the existing add, edit and delete routes, a new confirm route and a past-expenses batch route.
- The web app shows badges, a Confirm button, who is waiting, and a Settings action.

**Tech Stack:** TypeScript, Node 24 `node:sqlite`, Hono, `@atproto/lex` lexicon codegen, React (Vite), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-expense-history-design.md`

## Global Constraints

- Work on branch `ledger-db` in `/Users/nico/devel/aftermath/.claude/worktrees/ledger-db`.
- Commits use conventional commits, lowercase, and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Space type `at.afterm.history`, skey `self`, policy `{ $type: 'com.atproto.personalspace.policy' }`.
- Record collection `at.afterm.historyEntry`. The record key is the expense uri's last path segment (its tid).
- Confirmation never changes balances. `computeBalances` and `settle` stay untouched.
- Nothing writes to a person's PDS unless one of their own requests is in progress. There are no server-side jobs.
- Expenses only. Payments never get history entries or badges.
- All new UI text exists in English (`i18n/en.ts`) and Spanish (`i18n/es.ts`).
- Schema version goes from 1 to 2 through `PRAGMA user_version` in `openDatabase`.
- Run tests with `npx vitest run <path>` from the worktree root and typecheck with `npm run typecheck`.

## Review Focus

1. **Two people confirming at once, or a double click.** The upsert must be idempotent: one row and one PDS record per (expense, person).
2. **An edit lands between viewing and confirming.** The confirm request's cid no longer matches the current version, so it must answer 409 and write nothing. (Test in Task 5.)
3. **A history write that fails after the ledger write.** On add, edit and delete, the expense must still be returned as 201 or 200, and the person's row must stay unwritten. (Test in Task 5.)
4. **A person not in the expense pressing Confirm.** The route must answer 403 and write nothing. (Test in Task 5.)
5. **A past-expenses batch on an expense deleted since the backfill.** The row is dropped, not written, and the remaining count goes down. (Test in Task 6.)

---

## Component overview

```
web (GroupPage/Ledger/ItemPage badges, Home count, Settings past action)
        │  /api/groups/:g, /api/summary, /items/confirm, /api/history/past
        ▼
routes/app.ts ──► history/service.ts (HistoryService)
                      │                 │
                      ▼                 ▼
     storage/confirmations.ts      storage/history.ts (HistoryStorage → PDS space)
            (SQLite)
                      ▲
     shared/history.ts (participants, shareOf, versionCid, pendingStatus) ◄── also used by web
```

---

### Task 1: Spike. A private personal space on a real PDS (human in the loop)

This task is throwaway. Nothing it produces is kept except a short note.

**Files:**
- Create: `apps/server/scripts/history-spike.ts` (deleted at the end of the task)
- Modify: `docs/superpowers/specs/2026-12-10-expense-history-design.md`, the "To verify first" bullet, with the findings

- [ ] **Step 1: Temporarily add the history scope to `personalScope`**
  - Add `space:at.afterm.history?action=read&action=create&action=update&manage=create&collection=at.afterm.historyEntry` locally. Don't commit it.
- [ ] **Step 2: Write `history-spike.ts`**
  - It does `Auth.create` from `loadConfig()`, then `auth.personalAgent(process.argv[2])`. Then:
  - `com.atproto.space.createSpace` with `{ spaceType: 'at.afterm.history', skey: 'self', policy: { $type: 'com.atproto.personalspace.policy' } }`, tolerating `SpaceAlreadyExists`.
  - `com.atproto.space.putRecord` with a test `at.afterm.historyEntry` under rkey `spike`, then `com.atproto.space.getRecord` for it.
  - An unauthenticated `fetch` of `com.atproto.space.getRecord` on the user's PDS for the same record.
  - Print every response's status and body.
- [ ] **Step 3: Ask Nico to sign in on the locally running backend (`npm run dev:server`) with his real account and approve consent. Then run** `node --env-file-if-exists=.env apps/server/scripts/history-spike.ts <his did>`
  - **Expected:** create succeeds or returns SpaceAlreadyExists, put and get succeed, and the unauthenticated read fails with 401/403.
- [ ] **Step 4: Record the outcome**
  - Note the exact scope string that worked and the error code a session without the scope gets. Find that code by running once with the old scope.
  - **If a private space isn't possible, stop the plan and report to Nico.**
- [ ] **Step 5: Delete the script, revert the scope, and commit the note**

```bash
git add docs/superpowers/specs/2026-12-10-expense-history-design.md
git commit -m "docs: what the personal space spike found"
```

---

### Task 2: Shared history logic and the lexicon

**Files:**
- Create: `lexicons/at/afterm/historyEntry.json`
- Regenerate: `packages/shared/src/lexicon/` (`npm run lex`)
- Create: `packages/shared/src/history.ts`, `packages/shared/src/history.test.ts`
- Modify: `packages/shared/src/ledger.ts` (add `versionCid` to `LedgerItem`), `packages/shared/src/index.ts` (export history)

**Interfaces:**
- Produces:
  - `LedgerItem.versionCid: string`: the cid of the entry behind `current`. That's the latest applied revision's entry cid, or the original's when there are no revisions.
  - `participants(e: Expense): Did[]`: the payer plus `splitMembers`, deduplicated, payer first.
  - `shareOf(e: Expense, did: Did): number`: from `allocate`, 0 if not in the split.
  - `type Pending = 'unconfirmed' | 'changed' | 'removed'`
  - `type ConfirmationRow = { group: string; uri: string; user: string; cid: string; historyUri: string | null; confirmedAt: string }`
  - `pendingStatus(item: LedgerItem, user: Did, row: ConfirmationRow | undefined): Pending | null`
  - `historyKey(uri: string): string`: the last path segment.
  - `type HistoryEntry = at.afterm.historyEntry.Main`

- [ ] **Step 1: Write `historyEntry.json`**
  - Record, key `any`.
  - Required: `title`, `amount`, `currency`, `paidBy`, `myShare`, `group`, `expense`, `addedBy`, `expenseDate`, `confirmedAt`, `status`.
  - `group`: object `{ did, name? }`.
  - `expense`: `com.atproto.repo.strongRef`.
  - `status`: string with knownValues `active`, `deleted`, `removedMe`.
  - `previous`: array of max 20 `#version` items `{ title, amount, currency, paidBy, myShare, confirmedAt }`.
  - `description` is optional. Use the same field limits as `expense.json`.
- [ ] **Step 2: Run `npm run lex` and check that `at.afterm.historyEntry` appears under `packages/shared/src/lexicon/at/afterm/`**
- [ ] **Step 3: Write the failing tests in `history.test.ts`, using the fixtures from `fixtures.test-util.ts`**

```ts
it('versionCid is the original cid without revisions, the latest revision cid after an edit or delete')
it('participants: payer first, then split members, no duplicates')
it('shareOf: 100 equal between a and b gives 50 each, 0 for c')
it('pendingStatus: participant without row → unconfirmed')
it('pendingStatus: row with current cid → null')
it('pendingStatus: participant, row with old cid → changed')
it('pendingStatus: deleted, row with historyUri and old cid → removed')
it('pendingStatus: deleted, row with null historyUri → null')
it('pendingStatus: no longer participant, row with historyUri and old cid → removed; with null historyUri → null')
it('pendingStatus: deleted and never confirmed (no row) → null')
it('pendingStatus: a payment item → null')
it('historyKey("at://did:plc:g/at.afterm.expense/3lxyz") === "3lxyz"')
```

- [ ] **Step 4: Run `npx vitest run packages/shared/src/history.test.ts`. Expected: FAIL, the module is missing.**
- [ ] **Step 5: Implement**
  - Add `versionCid` in `resolveLedger`: keep each revision step's entry cid and set it when a step is applied.
  - Write `history.ts`.
- [ ] **Step 6: Run `npx vitest run packages/shared` and `npm run typecheck`. Expected: PASS.**
- [ ] **Step 7: Commit** `feat: shared history logic and the historyEntry lexicon`

---

### Task 3: Confirmations table, backfill on migration and on import

**Files:**
- Create: `apps/server/src/storage/confirmations.ts`, `apps/server/src/storage/confirmations.test.ts`
- Modify: `apps/server/src/storage/ledger-db.ts` (schema v2, and backfill in `importEntries`)

**Interfaces:**
- Consumes: `ConfirmationRow`, `participants`, `resolveLedger`, `liveItems` from shared.
- Produces: `class SqliteConfirmations` with:
  - `constructor(db: DatabaseSync)`
  - `forGroup(group: string): Map<string, Map<string, ConfirmationRow>>`, keyed by uri, then user
  - `get(uri: string, user: string): ConfirmationRow | undefined`
  - `upsert(row: ConfirmationRow): void`
  - `remove(uri: string, user: string): void`
  - `notInHistory(user: string, limit: number): ConfirmationRow[]`: rows with a null `historyUri`, oldest `confirmedAt` first
  - `countNotInHistory(user: string): number`
- Produces: `seedConfirmations(db: DatabaseSync, group: string, entries: LedgerEntry[], now: string): void`. It inserts, with `INSERT OR IGNORE`, a row with the current `versionCid` and a null `history_uri` for every participant of every live expense.

- [ ] **Step 1: Write the failing tests**

```ts
it('upsert then get returns the row; a second upsert overwrites it')
it('forGroup returns only that group\'s rows')
it('notInHistory returns only null-history rows of that user, limited, oldest first')
it('opening a v1 database adds the table and seeds rows for existing live expenses, none for deleted ones or payments')
it('importEntries seeds rows for the imported group in the same transaction')
it('a failed import seeds nothing')
```

- [ ] **Step 2: Run `npx vitest run apps/server/src/storage/confirmations.test.ts`. Expected: FAIL.**
- [ ] **Step 3: Implement**
  - Table `confirmations (group_did, uri, user_did, cid, history_uri NULL, confirmed_at, PRIMARY KEY (uri, user_did))`, with an index on `group_did` and a partial index on `user_did WHERE history_uri IS NULL`.
  - The v2 migration runs in `openDatabase`. It creates the table, then calls `seedConfirmations` for every distinct `group_did` in `ledger_entries`, then sets `user_version = 2`, all in one transaction.
  - `importEntries` calls `seedConfirmations` before `COMMIT`.
- [ ] **Step 4: Run `npx vitest run apps/server/src/storage`. Expected: PASS, including the existing ledger-db tests.**
- [ ] **Step 5: Commit** `feat: confirmations table seeded from existing expenses`

---

### Task 4: History storage on the PDS, and the scope

**Files:**
- Create: `apps/server/src/storage/history.ts`, `apps/server/src/storage/history.test.ts`
- Modify: `apps/server/src/storage/types.ts` (the `HistoryStorage` interface), `apps/server/src/auth/scopes.ts`, `apps/server/src/auth/oauth.test.ts`, `apps/server/src/routes/fakes.test-util.ts` (`MemoryHistory`)

**Interfaces:**
- Produces, in `types.ts`:

```ts
export interface HistoryStorage {
  /** The person's history entry for this key, or null. Creates the space on first use. */
  get(p: PersonalSession, rkey: string): Promise<HistoryEntry | null>;
  /** Writes the entry, creating the space first if needed. Returns the record's at:// uri. */
  put(p: PersonalSession, rkey: string, entry: HistoryEntry): Promise<string>;
}
```

- Produces: `class PdsHistory implements HistoryStorage`, using `xrpc` and `spaceRef(user, 'at.afterm.history')`.
- Produces: `class ConsentRequired extends StorageError` (status 403, error `ConsentRequired`). `PdsHistory` throws it when the PDS answers with the scope error code Task 1 recorded.
- Produces: `MemoryHistory` in fakes, with `entries: Map<user, Map<rkey, HistoryEntry>>`, `refuse: '' | 'consent' | 'down'` and `puts: number`.

- [ ] **Step 1: Write the failing tests, using a fake `Agent` that records calls**

```ts
it('put creates the personal space once, then putRecord with the personalspace policy and collection at.afterm.historyEntry')
it('put tolerates SpaceAlreadyExists')
it('get returns null on RecordNotFound and on a space that does not exist yet')
it('a scope refusal becomes ConsentRequired')
it('personalScope includes the history space scope string from Task 1')
```

- [ ] **Step 2: Run them. Expected: FAIL.**
- [ ] **Step 3: Implement**
  - Remember the users whose space is known to exist (a `Set` in memory), so `createSpace` is attempted once per process per user.
  - Add the scope string Task 1 found to `personalScope`.
- [ ] **Step 4: Run `npx vitest run apps/server/src/storage apps/server/src/auth`. Expected: PASS.**
- [ ] **Step 5: Commit** `feat: write history entries into a private personal space`

---

### Task 5: HistoryService and the routes: add, edit, delete, confirm, and status in views

**Files:**
- Create: `apps/server/src/history/service.ts`, `apps/server/src/history/service.test.ts`
- Modify: `apps/server/src/routes/app.ts`, `apps/server/src/routes/app.test.ts`, `apps/server/src/index.ts` (wiring)

**Interfaces:**
- Consumes: `SqliteConfirmations` (Task 3), `HistoryStorage` (Task 4), shared `pendingStatus`, `participants`, `shareOf`, `historyKey` (Task 2).
- Produces: `class HistoryService`:
  - `constructor(confirmations: SqliteConfirmations, history: HistoryStorage, now?: () => string)`
  - `record(p: PersonalSession, group: GroupInfo, item: LedgerItem): Promise<void>`. Writes the entry for this person's relation to the item's current state:
    - `active` with their share when they are a participant;
    - `deleted` when the item is deleted;
    - `removedMe` when they are no longer a participant.
    - It reads the existing entry and pushes its version onto `previous` (newest first, at most 20) when that entry is `active` and its `expense.cid` differs.
    - Then it upserts the row with `cid: item.versionCid` and the returned uri.
  - `status(group: string, items: LedgerItem[], user: Did): Record<string, { mine: Pending | null; waiting: Did[] }>`, for expense items only. `waiting` is the participants whose `pendingStatus` is `unconfirmed` or `changed`.
  - `pendingCount(group: string, items: LedgerItem[], user: Did): number`
- `createApp` deps gain `history: HistoryService`.
- `GroupView` JSON gains `confirmations` (the `status` result). Each `/api/summary` group gains `pending: number`.
- New route `POST /api/groups/:group/items/confirm` with body `{ uri, cid }`, answering `200 { ok: true }`.

- [ ] **Step 1: Write the failing service tests, with `MemoryHistory` and an in-memory db**

```ts
it('record writes active with myShare 50 for a 100 equal split, and a row with the version cid')
it('record after an edit pushes the earlier version onto previous')
it('record on a deleted item writes status deleted and keeps the fields')
it('record for someone removed by an edit writes status removedMe')
it('record leaves no row when the PDS write fails')
it('status: the adder is null; the other participant is unconfirmed; waiting lists them')
```

- [ ] **Step 2: Write the failing route tests in `app.test.ts`**

```ts
it('adding an expense writes the adder\'s history; bob sees it unconfirmed in GET /api/groups/:g')
it('adding still answers 201 when the adder\'s history write fails, and shows it unconfirmed for them')
it('a payment gets no history entry and no confirmations')
it('bob confirms: 200, his entry has myShare, and confirmations show him no longer waiting')
it('confirm with a stale cid answers 409 and writes nothing')
it('confirm by carol, who is not in the expense, answers 403 NotAParticipant and writes nothing')
it('confirm without the scope answers 403 ConsentRequired')
it('alice edits: alice stays confirmed, bob sees changed')
it('alice deletes after bob confirmed: bob sees removed; acknowledging writes status deleted')
it('an edit removing bob after he confirmed: bob sees removed; acknowledging writes removedMe')
it('summary counts pending expenses per group')
```

- [ ] **Step 3: Run `npx vitest run apps/server/src`. Expected: the new tests FAIL.**
- [ ] **Step 4: Implement**
  - Add, edit and delete: after the ledger write, re-read the item with `findItem`. If the actor is or was a participant (use `involved([item])`), call `history.record` inside a try/catch that logs `history write for <user> failed: <error>` and never fails the request.
  - Confirm: the item must exist and be an expense, otherwise 404. Answer 409 `Changed` if `cid !== item.versionCid`. Answer 403 `NotAParticipant` if `pendingStatus` is null for that person and they have no row. Otherwise call `record`, which raises its errors, so `ConsentRequired` reaches the client.
  - Use `group: { did, name: displayName ?? handle }`.
- [ ] **Step 5: Run `npx vitest run apps/server/src` and `npm run typecheck`. Expected: PASS.**
- [ ] **Step 6: Commit** `feat: confirm expenses into personal history`

---

### Task 6: Past-expenses batch route

**Files:**
- Modify: `apps/server/src/history/service.ts`, `apps/server/src/routes/app.ts`, and both test files

**Interfaces:**
- Produces:
  - `GET /api/history/past` answers `{ remaining: number }`.
  - `POST /api/history/past` answers `{ written: number, remaining: number }`. It processes up to 10 rows from `notInHistory(user, 10)`.
  - For each row: load the group's items (group session via `auth.groupAgent`; skip the group if there's none). If `pendingStatus` would be null and the item is live and involves the user, call `record`. Otherwise `remove` the row.
  - `ConsentRequired` propagates. Any other per-row failure stops the batch and answers 502 with what it had written so far.

- [ ] **Step 1: Write the failing tests**

```ts
it('writes seeded rows in batches of 10 and remaining goes to 0')
it('drops the row of an expense deleted since the backfill and does not write it')
it('drops the row when an edit removed the user')
it('answers ConsentRequired without writing when the scope is missing')
it('running again after a failure picks up only rows still not in history')
```

- [ ] **Step 2: Run them. Expected: FAIL.**
- [ ] **Step 3: Implement**
  - Batch size 10. Load each group's items once per batch.
  - Log `past history for <user>: wrote <n>, <remaining> left` per batch, and the error when a batch stops.
- [ ] **Step 4: Run `npx vitest run apps/server/src`. Expected: PASS.**
- [ ] **Step 5: Commit** `feat: add past expenses to personal history in batches`

---

### Task 7: Web app: badges, confirm, waiting, home count, Settings action, consent

**Files:**
- Modify: `apps/web/src/api.ts`, `apps/web/src/Ledger.tsx`, `apps/web/src/ItemPage.tsx`, `apps/web/src/GroupPage.tsx`, `apps/web/src/Home.tsx`, `apps/web/src/Settings.tsx`, `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/es.ts`, `apps/web/src/styles.css`
- Test: `apps/web/src/group.test.tsx`, `apps/web/src/pages.test.tsx`

**Interfaces:**
- Consumes: the `confirmations` and `pending` JSON from Task 5, and the routes from Tasks 5 and 6.
- Produces, in `api.ts`:
  - `confirm(group, uri, cid)`
  - `pastHistory()`, which answers `{ remaining }`
  - `pastHistoryBatch()`, which answers `{ written, remaining }`
  - `GroupView.confirmations`, `GroupSummary.pending`
- Consent: when an `ApiError` carries `ConsentRequired`, show a notice with "Give permission". It calls `api.login(me.handle)` and then `go(url)`.

- [ ] **Step 1: Write the failing component tests**

```ts
it('shows an Unconfirmed badge and a Confirm button on an expense pending for me')
it('shows Changed and Removed badges with Confirm and Acknowledge')
it('pressing Confirm calls api.confirm with the item uri and versionCid, then reloads')
it('lists who has not confirmed yet on the item page')
it('shows nothing for payments and for expenses I confirmed')
it('Home shows the pending count per group when above 0')
it('Settings runs batches until remaining is 0, showing progress; stops on unmount')
it('a ConsentRequired error shows the permission notice')
```

- [ ] **Step 2: Run `npx vitest run apps/web`. Expected: FAIL.**
- [ ] **Step 3: Implement**
  - Badges go in the ledger "what" cell.
  - The Settings loop calls `pastHistoryBatch` while it is mounted and `remaining > 0`, and stops on a thrown error, showing it.
  - Add the strings in both languages.
- [ ] **Step 4: Run `npx vitest run apps/web` and `npm run typecheck`. Expected: PASS.**
- [ ] **Step 5: Commit** `feat: confirm expenses and add past ones to history in the app`

---

### Task 8: Docs, stats and the e2e scenario

**Files:**
- Modify: `apps/server/src/storage/README.md`, `README.md`, `deploy/stats.sh`, `docs/e2e.md`

- [ ] **Step 1: Write the docs**
  - The storage README gets the history space, the confirmations table and what the null `history_uri` means.
  - The main README mentions personal history in one line.
  - `docs/e2e.md` gets a scenario: alice adds an expense with bob, bob confirms, the record exists in bob's history space, and an unauthenticated read is refused.
- [ ] **Step 2: Extend `deploy/stats.sh`**
  - Add counts from `afterm.db`: `SELECT count(*) FROM confirmations` and `... WHERE history_uri IS NULL`.
  - Check it with `bash -n deploy/stats.sh`.
- [ ] **Step 3: Run `npm test` and `npm run typecheck`. Expected: all PASS.**
- [ ] **Step 4: Commit** `docs: personal expense history`
