# storage: the ledger database, and what the group host was checked to support

## 0. Where the ledger lives

The ledger is in the backend's own SQLite file, `$DATA_DIR/afterm.db`
(`ledger-db.ts`): `ledger_entries(seq, group_did, uri, cid, collection,
created_by, created_at, record)` holds every expense, payment and revision, and
`migrated_groups(group_did, migrated_at)` lists the groups already carried over.
`groups_to_set_up(group_did, created_at)` lists the groups created here whose
first setup hasn't worked yet.
`backup.ts` writes a `VACUUM INTO` snapshot daily to
`$DATA_DIR/backups/afterm-YYYY-MM-DD.db` (through a `.tmp` file, then renamed)
and keeps 14.

Groups, membership, invites and sign-in are still on atproto. The group's
`at.afterm.ledger` space is read only once per group, to carry it over:
`MigratingLedger` (`ledger.ts`) copies the old space on the group's first use,
with the reading member's group session, then marks the group migrated. Groups
created from now on are marked migrated at creation, and the space is not
created at all. Nothing writes to a ledger space any more. Membership checks
are cached for 60 seconds (`cached.ts`).

## Personal expense history

Each person can keep their own copy of the expenses they take part in, in a
private space on their own PDS: type `at.afterm.history`, skey `self`, no
members and no public read. The app creates it on the first confirmation
(`com.atproto.space.createSpace` with a `com.atproto.personalspace.policy`;
`SpaceAlreadyExists` means it is there). Its ref is
`at:space/<did>/at.afterm.history/self` (`spaceRef` in `names.ts`), not an
`at://` uri. Records are `at.afterm.historyEntry`, written with
`com.atproto.space.putRecord`; the record key is the expense's ledger tid, so
confirming again overwrites it, and the entry keeps up to 20 earlier versions in
`previous`. Its `status` is `active`, `deleted` or `removedMe`.

Checked on 2026-12-10 against a real bsky.social PDS: an unauthenticated
`getRecord` answers 401 `AuthMissing`; a write the session isn't granted answers
403 `ScopeMissingError`, which the app turns into `ConsentRequired` (a re-consent
redirect). The personal scope is
`space:at.afterm.history?action=read&action=create&action=update&manage=create&collection=at.afterm.historyEntry`
(`auth/scopes.ts`). It has no delete, so the app can't remove a history record.

Who confirmed what is app state, not the ledger: the `confirmations` table in
`afterm.db` (`confirmations.ts`), `(group_did, uri, user_did, cid, history_uri,
confirmed_at)`, primary key `(uri, user_did)`, updated in place. `cid` is the
version of the expense the person confirmed; an expense is pending for them when
it differs from the current version's, or there is no row. Schema version 2
seeded a row for every participant of every existing expense, and the lazy
carry-over of a group seeds them the same way.

A null `history_uri` means "counted as confirmed, but not yet in the person's
history". Such a row never makes a deleted expense, or one that no longer
involves the person, pending, since there is nothing in their history to mark.
Settings' "Past expenses" row, with its "Add past expenses" button, fills those
in, 10 a time: `GET /api/history/past` gives `remaining`, and `POST /api/history/past` writes
the next batch with the person's own session and returns `written` and
`remaining`. The page loops while it is open; leaving stops it, and the next run
picks up the rows still null.

The sections below describe what was checked against the group host; section 4
(listing the ledger space) is now used only for that one-time copy.

This is the only module that calls Spaces/Groups. Checked against the
reference host, `bluesky-social/group-host` at commit `71a4abbfae8de45af217a2c23f1abb6a46a0fbc5`
(2026-12-05), from its docs (`docs/reference/api.md`, `docs/design/spaces.md`,
`docs/design/signing-in.md`) and its two TypeScript example apps
(`examples/join-a-group`, `examples/read-a-group`). The host itself was not
run here: see "Not yet verified live" below.

## 1. Which names it serves

The host serves the spec's names, `org.atgrp.*` (`org.atgrp.policy`,
`org.atgrp.confirmation`, `org.atgrp.requestJoin`, `org.atgrp.invite`, ...).
The `fyi.opensocial.*` names belong to the older hosted deployment at
opensocial.fyi, which other projects call deprecated. `names.ts` keeps both
behind one table, defaulting to `org.atgrp`; set `GROUP_NAMESPACE=fyi.opensocial`
to target the old one.

## 2. The group session's scope

A group session asks only to read the old ledger space, for the one-time copy:
`space:at.afterm.ledger?skey=self&action=read` (`auth/scopes.ts`). There are no
create or `manage=create` scopes, and `setupGroup` no longer creates the space.
At approval the host keeps a `space:T?...` scope if some group space of type T
lets the approving member's roles read what's asked, and checks the roles again
on every call (`ScopeMissing` / `Forbidden`). Older groups still have the
ledger space and its `org.atgrp.policy` grant from when it was written to.

## 3. Which alpha atproto packages to pin

All at `0.0.0-spaces-alpha-20261124235736` (npm tag `alpha`, published from
atproto's `permissioned-data-alpha` branch, commit `1f510f8e`):

- `@atproto/oauth-client-node`: personal and group OAuth sessions.
- `@atproto/lex`: XRPC client (`Client`) and `lex build` codegen.
- `@atproto/lex-space`: `SpaceClient`, `SpaceReader`,
  `delegationTokenProviderFor`, `memberspace.policy`.

## 4. How a member lists and reads ledger records (one-time copy)

Two ways, both with the member's group session:

- `org.atgrp.internal.listSpaceRecords` (host-specific, simplest): the host's
  index of the space, filtered by `collection`, newest first, 50/page (max 100),
  with a cursor. It checks the policy on every call.
- Spec route: `com.atproto.space.getDelegationToken` then
  `authorizeSpaceSync` for a credential, then `com.atproto.space.listRecords`
  on the group's repo. `SpaceReader.openSpace(...).allRecords()` from
  `@atproto/lex-space` does all of it.

Afterm.at wrote every ledger record in the group's own repo, so the
spec-only route reads just one repo. The adapter uses `com.atproto.space.listRecords`
on the group's repo with the group session (the session reads its own repo in
a space when its scope reads there and its member reads the space).

## Other facts the adapter relies on

- Group creation: **not** OAuth with `prompt=create`. Checked live against
  group-host 0.14.0 on 2026-12-06: its authorization metadata names no
  `prompt_values_supported`, and it reads `prompt` only when signing a person
  up at their PDS, so an app's `prompt=create` arrives as a plain "sign in as a
  group" (the console says "No group you can sign it in as"). The person calls
  `org.atgrp.internal.createGroup` through their PDS instead (`atproto-proxy:
  <host did>#atgrp`, personal scope `rpc:org.atgrp.internal.createGroup?aud=*`)
  with `handle` (one label under the host's handle domain, from
  `describeServer`'s `availableUserDomains`), `displayName`, `joinPolicy:
  invite` and `metaPublicRead: false`; then the app signs in as the new group
  over OAuth. Only founders may create (`NotAllowed`): host admins, people who
  redeemed an invite code, or everyone when `INVITE_REQUIRED=false`.
  `provisionGroup` would skip the approval step, but needs the app in the
  host's `PROVISIONING_CLIENTS` and a hand-built DPoP proof.
- `org.atgrp.config.joinPolicy` lives in the meta space at key `self`.
- Invites: the group writes `org.atgrp.invite` into the invitee's
  `org.atgrp.inbox` space (`authority` = invitee DID, skey `self`) with
  `com.atproto.space.createRecord`. The role needs the `invite` action, which
  only `admin` holds by default. The host also keeps its own list of waiting
  invites (`org.atgrp.internal.getActorInvites` for the invitee), so an invite
  sent before the inbox exists still admits them.
- Accepting: `org.atgrp.requestJoin { group, invite }` with the person's own
  service auth, proxied through their PDS (`atproto-proxy: <hostDid>#atgrp`).
  Afterm stops there: it never writes or deletes an `org.atgrp.confirmation`.
  The spec doesn't require one, and the host's own console doesn't write one
  either.
- Roster: `org.atgrp.internal.listMembers` returns members and roles. Only a
  membership grants access; a confirmation only affects the roster.
- Leaving: `org.atgrp.leaveGroup` with personal service auth, proxied to the
  group's own host (its `#atgrp` service DID), not the configured one.
- `com.atproto.space.createRecord` takes `validate: false`, since the host
  doesn't know `at.afterm.*` lexicons.

## Connecting groups from other hosts

Afterm can use a group on any atproto group host, not just `GROUP_HOST_URL`.
There is no network-wide group discovery in the spec, so the person names the
group: its handle, its DID, or a link that contains either.

- `groups/finder.ts` turns the input into candidates (a link's path segments
  first, its hostname last; IP addresses dropped), resolves the first that
  answers, and reads the public `org.atgrp.declaration` to say whether the
  account is a group. Name and avatar come from the meta `about` record when
  it is public. A group without a declaration can still be connected: its
  host's sign-in decides.
- In production (`PUBLIC_URL` on https) the lookup and the personal client's
  handle and DID resolution go through `safeFetchWrap` (5 s timeout, no
  private addresses). Session, token and XRPC traffic keep the default fetch.
- Connecting is the existing group sign-in. The web app opens it in a new tab,
  and every group sign-in returns to `/connected`, whatever started it. The
  callback adds `connected=<did>`, or `error=<code>&group=<did>`: `notMember`
  when the person isn't a member, which also drops the group session,
  `groupSignIn` when the sign-in fails, and `group` when the membership can't
  be checked. `/connected` tells the other Afterm tabs through
  `BroadcastChannel`, and a tab trusts only `/api/groups`. Nothing is written to
  the group or to the person's repo.
- With `setup: true`, connecting finishes a new group: an admin's sign-in also
  sets the group up. Until that works the code is `groupNotReady`, and the
  session is kept. The server also remembers a group made through
  `POST /api/groups` until its setup works (`groups_to_set_up`,
  `pending-setup.ts`): any admin's connect sets such a group up, from any tab
  or device, with or without `setup`. Other groups still get nothing written.
- A group that never had the old `at.afterm.ledger` space opens with an empty
  ledger (`isMissingSpace` in `ledger.ts`): the host has to answer
  `SpaceNotFound` or `RecordNotFound`; any other refusal, a bare 404 included,
  fails the list and the import is tried again.

Known gaps:

- OAuth authorization-server metadata and the group client's DID resolution
  still use the default fetch, without the `safeFetchWrap` guard.
- A typed handle can appear in the outbound span's `url.full` for its
  `/.well-known/atproto-did` lookup.

Checked on 2026-12-13 with unit and route tests only. Still to check against a
second live host: the preview, that its sign-in accepts Afterm's group scope
(including `space:at.afterm.ledger?skey=self&action=read`), the not-a-member
redirect, a handle that resolves to `127.0.0.1` with an https `PUBLIC_URL`,
and leaving through the group's own host.

## Not yet verified live

The host could not be built or run in this environment. Running it needs Rust,
an alpha atproto dev-env build (`GROUP_HOST_DEV_ENV`), and portless's https
proxy on port 443 (sudo). Check these against a running host before relying on
them:

- that the console's approval page keeps
  `space:at.afterm.ledger?skey=self&action=read` for a plain `member` when the
  space exists;
- the exact `com.atproto.space.listRecords` response shape for the group's
  session.

## How the adapter reads invites

Pending invites come from the host's `org.atgrp.internal.getActorInvites`,
proxied through the person's PDS. That answer has no invite URI, so
`requestJoin` is sent with `invite` only when the caller has one; the host
admits a person with a waiting invite either way. Reading the invite records
out of the person's `org.atgrp.inbox` needs the space-credential flow
(`@atproto/lex-space`'s `SpaceClient`), which is not wired in yet.
