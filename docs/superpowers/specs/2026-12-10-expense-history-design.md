# Personal expense history

Date: 2026-12-10

## Intent

People should own their spending history. Today an expense lives only in
Afterm.at's database (see `2026-12-10-ledger-in-app-database-design.md`). With
this change, each person who takes part in an expense confirms it, and at that
moment Afterm.at writes a copy into a private space on that person's own PDS.
The copy holds what the expense was, who paid, the total and that person's share.

Example: Nico pays 100, split equally with Ana. The ledger stores the
expense. Nico's history gets "paid 100, my share 50" at once. Ana sees the
expense as unconfirmed; when she confirms, her history gets "Nico paid 100, my
share 50".

## Goals

- A private personal history space on each person's PDS, readable only by them
  and apps they authorize.
- Confirming an expense writes it into the confirming person's history, from
  their signed-in session.
- The person who adds an expense confirms it by adding it.
- The app shows which expenses the signed-in person hasn't confirmed, and for
  each expense which participants haven't.
- Edits and deletes of a confirmed expense ask the affected people to confirm
  again, and their history keeps a trace of what happened.
- A one-time action per person adds all their past expenses to their history.

## Non-goals

- Confirmation affecting balances. An expense counts in balances as soon as it
  is added, exactly as today.
- Rejecting an expense. Someone who disagrees edits it or asks whoever added it.
- Payments (settle-ups) in the history. Expenses only.
- Proof of confirmation that others can check without trusting Afterm.at.
- Writing to anyone's PDS while they are not using the app.

## Anti-goals

- Spending history in a public repo.
- An entry silently disappearing from someone's history.
- One slow participant holding up the group's balances.
- Groups waking up to a wall of "unconfirmed" badges on expenses that existed
  before this shipped.

## Constraints

- Builds on the `ledger-db` branch: the ledger is in SQLite (`ledger-db.ts`,
  schema versioned with `PRAGMA user_version`), groups stay on atproto.
- The backend writes to a person's PDS with their personal OAuth session
  (confidential client, `restore(did)`), as it already does for
  `at.afterm.preferences`.
- The personal scope (`apps/server/src/auth/scopes.ts`) must grow; people
  signed in before this see the consent screen once.
- One small server: no extra services.

## Approaches considered

- **Confirmation state in the app's database (picked).** A table records who
  confirmed which version of which expense and which history record was written.
  The personal space only holds the copy. Cheap badges ("2 haven't confirmed"),
  fits the SQLite ledger. Trade-off: "Ana confirmed this" is the app's word,
  backed by the copy in Ana's space, which only Ana can read.
- **Confirmation records in the group's space, signed by each member's PDS.**
  Checkable without the app and a step toward the atproto ledger to explore
  later, but it puts Spaces back in the money path just as `ledger-db` takes it
  out, and badges would depend on reading the group host.
- **The personal history as the source of truth.** Ruled out: the app can only
  read a person's space through their own session, so it couldn't show anyone
  else's status.

Also decided in conversation: a private personal space rather than the public
repo, and confirmation not affecting balances (it is a personal step).

## Design

### The history space

- A personal space on each person's PDS, type `at.afterm.history`, skey `self`,
  private: no public read, no public write, no members. Only the owner and apps
  they authorize can read it. Created the same way the `org.atgrp.inbox` space
  is (`com.atproto.memberspace.policy` style), on the first confirmation if it
  doesn't exist.
- **Verified on 2026-12-10** against a real bsky.social PDS (Nico's account,
  `cortinarius.us-west.host.bsky.network`):
  - `com.atproto.space.createSpace` with `{ spaceType: 'at.afterm.history',
    skey: 'self', policy: { $type: 'com.atproto.personalspace.policy' } }`
    answers 200, and `SpaceAlreadyExists` (400) the second time.
  - The space ref is `at:space/<did>/at.afterm.history/self` (`spaceRef` in
    `names.ts`), not an `at://` uri.
  - `com.atproto.space.putRecord` and `getRecord` with the session work. The
    record uri is `at:space/<did>/at.afterm.history/self/<did>/at.afterm.historyEntry/<rkey>`.
  - An unauthenticated `getRecord` answers 401 `AuthMissing`: the space is private.
  - The scope requested is
    `space:at.afterm.history?action=read&action=create&action=update&manage=create&collection=at.afterm.historyEntry`.
    The PDS grants it with the user's DID as `authority`.
  - A write the session isn't granted answers 403 `ScopeMissingError`. That is
    the signal for `ConsentRequired`.
  - One test record (rkey `spike`) stays in Nico's history space. The scope has
    no delete, so the app can't remove it.

### The history record

- New lexicon `at.afterm.historyEntry`, key `any`, written into the history
  space with the record key derived from the expense (its ledger tid), so each
  expense has one history record and confirming again overwrites it.
- Fields: `title`, `description?`, `amount` and `currency` (the expense total),
  `paidBy` (DID), `myShare` (minor units, computed with the same split code the
  balances use), `group` (DID and display name at the time), `expense` (strongRef
  to the ledger entry: its uri and the cid of the version confirmed),
  `addedBy` (DID of whoever added the expense), `expenseDate` (the expense's
  `createdAt`), `confirmedAt`, `status` (`active` | `deleted` | `removedMe`), and `previous`:
  an array of earlier versions (title, amount, currency, paidBy, myShare,
  confirmedAt), newest first, capped (builder's call, e.g. 20).

### Confirmation state

- New table `confirmations`: group DID, expense uri, user DID, confirmed cid (the
  version confirmed), history record uri, confirmed at. Primary key (expense uri,
  user). Schema version bumped to 2.
- The current version's cid is the latest revision's entry cid, or the
  original's when it has no revisions.
- An expense is **pending** for a user in one of three ways:
  - **unconfirmed:** they are a participant of the current version and have no row;
  - **changed:** they are a participant, have a row, and its cid differs from the
    current version's;
  - **removed:** they have a row with a history uri (it is in their history), its
    cid differs from the current version's, and the expense was deleted or no
    longer involves them.
- A row with a null history uri (an old expense not yet in their history) never
  makes a deleted expense, or one that no longer involves them, pending: there is
  nothing in their history to mark. (Builder check, my call.)
- Unlike the ledger, this table is updated in place: it is app state, not the
  record of the money.

### Who is a participant

- The payer and everyone in the split of the current version. Someone added to an
  expense by an edit becomes unconfirmed. Someone removed by an edit who had it in
  their history sees it as **removed**; acknowledging sets their entry's status to
  `removedMe` (kept, not deleted). (Builder check, my call.)

### Adding an expense

- `POST /api/groups/:group/expenses` writes the ledger entry as today, then
  writes the adder's history record and confirmation row, if the adder is a
  participant. If the history write fails, the expense still stands and the
  adder simply sees it as unconfirmed, with a way to retry.

### Confirming

- `POST /api/groups/:group/items/confirm` with the expense uri (and the cid the
  person saw, so they don't confirm a version they never looked at; a mismatch
  returns a conflict and the page reloads).
- Writes the history record with the person's session, then upserts the
  confirmation row. If the PDS write fails, nothing is recorded and the error is
  shown with a retry.
- If the session lacks the new scope, the route answers with a re-consent
  redirect; after consent the person lands on the home page (the existing
  login flow) and confirms again. Returning to the expense is a later nicety.

### Edits and deletes

- Whoever edits or deletes an expense confirms by doing so, like the person who
  adds it: `PUT` and `DELETE /api/groups/:group/items` write their history
  record (if they are or were a participant) with the same "the ledger stands if
  the history write fails" handling. (Builder check, my call.)
- Editing a confirmed expense changes the ledger at once (as today). Every
  participant whose confirmation cid no longer matches sees it as **changed** and
  confirms again; the history record is overwritten with the new version and the
  old one pushed onto `previous`. The app reads the existing history record to
  build `previous`, so the scope includes read access to the person's own history
  space. If the record isn't there (an old expense never added), `previous` starts
  empty.
- Editing an old expense (null history uri) makes it **changed** for its
  participants like any other edit: the new content is news to them. Only the
  edited expense gets a badge.
- Deleting an expense: participants who had confirmed see it as **removed**.
  Acknowledging sets the history record's `status` to `deleted` (kept, not
  removed). Participants who never confirmed have nothing to acknowledge.

### Existing expenses

- At migration time (schema version 2), every existing expense gets a
  confirmation row per participant with the current cid and a null history
  uri, so nothing old shows as pending. Expenses from groups imported later by
  the lazy carry-over get the same treatment in the same transaction.
- A null history uri means "counted as confirmed, not yet in your history".
- Settings gets an **"Add my past expenses to my history"** action. It writes
  every expense where the person has a row with a null history uri and that
  still involves them and isn't deleted, filling in the uri as it goes.
- The page drives it: it calls a "next batch" endpoint in a loop and shows
  progress from the counts it returns. Leaving the page stops it; running it
  again picks up the rows still null. Nothing writes to the person's PDS once
  they've gone. (Builder check, my call: a server-side job would keep writing
  after they leave, which the non-goals rule out.)

### What the web app shows

- On the group page and item page: an "unconfirmed" / "changed" / "removed" badge
  on expenses pending for the signed-in person, with a Confirm (or Acknowledge)
  button.
- On each expense: who hasn't confirmed yet (avatars or names).
- On the home summary: a count of pending expenses per group.
- `GET /api/groups/:group` and `/api/summary` gain the pending information; the
  balances don't change.

### Permission

- `personalScope` adds the history space with `manage=create`, and read and
  write access to `at.afterm.historyEntry` in it (exact scope strings per the
  permission spec, builder's call).
- Sessions granted before this lack it. The app detects that (scope on the
  session, or the PDS refusing) and sends the person through consent once. Get
  the scope right the first time: every change means another round of consent
  for everyone.

### Observability

- Logged: history writes that fail (with the PDS error, not the record), the
  re-consent redirect, and progress and failures of the past-expenses action.
- `deploy/stats.sh` gains counts of confirmations and pending expenses.

## Left to the builder

- Table and column names, the exact lexicon field names, the cap on `previous`.
- Batch size and pacing of the past-expenses action.
- Exact scope strings.
- Badge wording, placement and the i18n strings (English and Spanish).
- Test approach: confirmations against a temporary SQLite file; history writes
  against the fake PDS in `fakes.test-util.ts`.
