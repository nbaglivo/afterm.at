# Ledger in the app's database

Date: 2026-12-10

## Intent

Groups and identity stay on atproto: the group account, its members, roles and
invites live on the group host, and people sign in with their atproto account.
The ledger (expenses, payments, revisions) moves out of the group's
`at.afterm.ledger` space into Afterm.at's own SQLite database.

Why: writing every ledger record as the group into one shared group repo makes
"who added this expense" hard to reason about. The author of every record is the
group's DID, and `createdBy` is only the backend's word anyway. What matters is
accountability, meaning members can see who added and changed what. Having the
app be the trusted record of that is acceptable for now, and an app database is
easier to evolve than Spaces records.

## Goals

- Every ledger item records who created it and who made each later change, with
  timestamps (the existing revision history, unchanged for users).
- Existing ledgers on afterm.at are carried over, with authors, timestamps and
  revision history intact.
- Only current members of a group can read or write its ledger.
- Nightly backups on the server.
- The ledger sits behind one interface, so an atproto-backed version can return
  later.

## Non-goals

- Authorship that can be proven independently of Afterm.at (signed records in
  each member's own repo). To be explored later, not part of this change.
- Off-server backups.
- Changing what users see: same pages, same API responses, same history view.
- Moving groups, membership, invites or preferences off atproto.

## Anti-goals

- Losing or changing any carried-over expense, payment or revision, or any
  balance.
- Two live sources for a ledger (reading the old space and the database side by
  side after a group is migrated).
- A removed member keeping access to the ledger.

## Constraints

- One 1 GB server, shared with the group host and other services: no extra
  database container.
- Node 24+ (the image is `node:24`; `node:sqlite` is built in), Hono backend, Docker compose deploy with
  `/var/lib/afterm` mounted at `/data`.
- The backend only reads a group's ledger space through a member's own group
  session. It has no group-wide credential.

## Approaches considered

- **App database (picked).** Ledger in SQLite, membership still from the group
  host. Simple, the ledger survives members leaving, the app is the record of
  authorship.
- **Records in each member's own repo inside the group's space.** Authorship
  signed by the member's PDS and checkable without the app. But a member's
  entries vanish when they leave or delete their account, and it keeps the
  hardest, least-verified part of the stack (Spaces) in the money path. Kept
  for later.
- **Stay as is (group-authored records in the group repo).** Doesn't address
  the authorship concern.

## Design

### Storage split

`GroupStorage` (`apps/server/src/storage/types.ts`) is split:

- `GroupDirectory`: everything about groups on atproto (`groupInfo`,
  `membership`, `members`, `invite`, `createGroup`, `myGroups`,
  `pendingInvites`, `acceptInvite`, `leaveGroup`, `handleDomain`, `setupGroup`).
  Still implemented by `host.ts`.
- `LedgerStore`: `write(group, createdBy, record)` and `list(group)`, returning
  the same `LedgerEntry` shape (`uri`, `cid`, `record`) as today. The new
  implementation is `apps/server/src/storage/ledger-db.ts` on `node:sqlite`.

Routes keep calling `resolveLedger`, `computeBalances` and `settle` on
`LedgerEntry[]` unchanged, so the web app needs no change.

### Database

- File `$DATA_DIR/afterm.db`, WAL mode, opened once at start.
- A `ledger_entries` table: group DID, uri (unique), cid, collection, createdBy,
  createdAt, the record as JSON, and insertion order. Indexed by group.
- A `migrated_groups` table: group DID and when it was imported.
- Schema versioned with `PRAGMA user_version`, applied at start.
- Append-only, as today: edits and deletes are revision rows pointing at the
  original's uri. No row is ever updated or deleted.

### Identifiers

- Carried-over records keep their `at://` uri and cid, so existing revisions
  still point at them and links in the web app keep working.
- New records get a uri of the form `at://<group DID>/<collection>/<tid>` and a
  cid that is a CIDv1 (raw codec, SHA-256, base32, `bafkrei...`) of the record's
  JSON. Both are lexicon-valid, because revisions reference records through a
  strongRef. The web app treats uris as opaque strings already.

### Authorship

- `createdBy` and `createdAt` are set by the backend from the signed-in user, as
  today, and stored both in the record and in their own columns.

### Membership checks

- Every group route already asks the host for the caller's membership with
  their group session. That stays, behind a cache of about 60 seconds per
  (group, user), shared with the member list the ledger validation uses.
- Someone who leaves or is ejected loses read and write access within a minute.
  Their past entries stay in the ledger under their name, and items they are
  on can still be edited by others (current behaviour).
- Leaving through the app clears that user's cache entry at once.

### Carrying over existing ledgers

- Lazy, per group: on the first read or write of a group's ledger from any
  route (the group page, the home summary, a new expense) while it isn't in
  `migrated_groups`, the backend reads the whole ledger space with that
  member's group session (`listLedger` as today), inserts every entry and marks
  the group migrated, in one transaction.
- Concurrent first requests for the same group wait on one in-flight import
  (per-group promise in memory; the transaction and unique uri make a repeat
  harmless).
- If reading the space fails, nothing is marked and the request returns the
  usual error. The next request tries again. Writes to a not-yet-migrated group
  wait for its import.
- New groups are marked migrated as soon as they are created (`POST /api/groups`, and again in the group callback), with no import.
- The ledger spaces are left in place, unused. Nothing is deleted from the
  group host.

### Group setup and scopes

- `setupGroup` no longer creates the ledger space for new groups. It keeps
  setting the join policy.
- The group OAuth scope drops the ledger `action=create` and `manage=create`
  scopes. It keeps the ledger `action=read` scope until every group is
  migrated, since the import reads with it. Removing it later is a follow-up.

### Backups

- An in-process nightly job writes a consistent snapshot with `VACUUM INTO`
  to `$DATA_DIR/backups/afterm-YYYY-MM-DD.db` and keeps the 14 newest.
- A failed backup is logged and doesn't affect requests.

### Operations

- Docs: `README.md` and `apps/server/src/storage/README.md` say where the
  ledger lives now. `deploy/README.md` says what to back up and how to restore
  (stop the server, copy a snapshot over `afterm.db`, start).
- `deploy/stats.sh` is checked for anything that counted ledger records on the
  group host.

## Left to the builder

- Table and column names, the exact tid/cid helpers.
- Where the cache lives and how it's wired into the routes.
- Test approach: the `LedgerStore` against a temporary SQLite file; the
  migration against the existing fake host from `fakes.test-util.ts`.
