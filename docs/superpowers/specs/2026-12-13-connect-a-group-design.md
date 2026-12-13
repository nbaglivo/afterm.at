# Connect a group from any host

## Why

Afterm only lists groups on its own group host (group.nbaglivo.dev), because
`myGroups` asks that host's `internal.getActorGroups`. People are in groups made
in other apps (Zeens, the group-host console) and hosted elsewhere, and want to
split expenses in those too.

The network can't tell Afterm which groups someone is in:
- The spec has no "my groups" lookup.
- Membership records are private to each group.
- `com.atproto.space.listSpaces` only finds groups where the person wrote an
  `org.atgrp.confirmation`, and the group-host console never writes one.

So the person tells Afterm, the way Zeens does: they connect a group by its
handle or a link to it.

## What

### Home: two tiles

At the end of "Your groups" sit two dashed tiles, side by side: **Start a new
group** and **Connect a group**. Chosen from clickable HTML mocks (canvas
"Connect a group: UI options", option B with "two tiles").

- Clicking one tile:
  - it stretches to the full row,
  - the other shrinks away,
  - the tile's border turns solid,
  - its `+` turns into `×`,
  - its form unfolds.
- Clicking the header again closes it, and the other tile comes back.
- **Start a new group** holds the same name and handle fields as the New group
  page (`CreateGroupForm`), with the same behaviour.
- **Connect a group**:
  - One field, "Its handle or a link to it". It takes a handle
    (`flatmates.groups.example.com`, with or without `@`), a DID, or a URL that
    contains either one as a path segment.
  - As the person types (debounced), Afterm looks the group up and unfolds a
    preview: avatar or initial, name, and "on <host>".
  - A **Connect** button sends them to sign in at the group's host.
  - A line under the field says that Connect takes them to the group's host to
    sign in, and that nothing is added to the group.
- With no groups yet, the two tiles appear under the "no groups" line. The
  current "Start one" link goes.
- The sidebar's "+ New group" link and the New group page stay as they are.

### Motion

Subtle, built from the app's existing motion:
- **Timing:** 0.3 s with `cubic-bezier(.3, .7, .3, 1)`.
- **Tile width:** the tiles change width through `flex-grow`.
- **Unfolding:** the form and the preview unfold with `grid-template-rows: 0fr → 1fr`.
- **Content:** fades in and drops 4 px, starting about 0.1 s after the tile begins to open.
- **The new group's card:** it rises into the list (fades in, moves up 10 px,
  scale .98 → 1, about 0.45 s) when the person comes back from signing in.
- **Animations off:** with the footer switch off (`[data-motion='off']`) or
  reduced motion, nothing animates.

### Coming back from the host

- **Connect:** the person lands on Home. The new group's card rises in and is
  briefly highlighted.
- **Create:** unchanged. The person lands on the new group's page, where they
  invite people.

### When it doesn't go through

Each case shows inside the open Connect tile:

- **No group found:** the handle doesn't resolve, or the URL holds no handle or
  DID. "No group answers to <input>. Check the spelling, or ask someone in the
  group for its handle."
- **Not a group:** the account resolves, but it isn't a group.
- **Not a member:** sign-in worked, but the person holds no membership. "You're
  not in <name>." There is no "Ask to join".
- **Sign-in not finished:** cancelled or refused at the host. "You didn't finish
  signing in to <host>, so <name> isn't connected." with a "Try again" button.
- **Already connected:** the preview shows "Already in your groups" and an
  **Open** button in place of Connect.
- **Host unreachable:** "The group's host did not answer. Try again." This uses
  the existing `UpstreamFailure` message.

### Confirmations: gone

Afterm never writes or deletes an `org.atgrp.confirmation`:
- Remove the confirmation `putRecord` from `acceptInvite`.
- Remove the confirmation `deleteRecord` from `leaveGroup`.
- Remove `space:<members>?authority=*&collection=<confirmation>&action=create&action=delete`
  from the personal scope.

Confirmations that people already wrote stay in their repos. The spec says apps
ignore a confirmation that has no membership behind it. This is unrelated to the
`confirmations` table, which records expense confirmations and is unchanged.

### Leaving reaches the right host

"Leave group" sends `leaveGroup` to the group's own host, not to Afterm's
configured one. It is the only way to drop a group from Afterm; there is no
separate "Remove from Afterm".

## Non-goals

- "Ask to join", or any joining from the Connect tile.
- Invites from other hosts. `getActorInvites` still asks only Afterm's own host.
- Listing groups automatically (`listSpaces`, declarations, relays).
- Hosts that serve the old `fyi.opensocial.*` names. Groups on other hosts must
  serve the spec's `org.atgrp.*` names.
- Changing the New group page or the sidebar.

## Anti-goals

- Writing anything to the group, or into the person's repo, on connect.
- Showing a group the person isn't a member of.

## Approaches

- **Two tiles on Home** (picked): starting and connecting sit together where the
  groups are, and each opens in place.
- One Connect tile, plus an "or start a new one" link to the New group page:
  rejected. Creating stays on a separate screen.
- One "Add a group" tile that opens to a choice: rejected. It costs an extra
  click on both paths.
- An "Add a group" page (option A) and a paste box with a sign-in screen
  before leaving Afterm (option C): rejected in the earlier round. C's input,
  which accepts a handle, a DID or a link, was kept.

## How it's built (decided)

- **Signing in to the group:** the existing `auth.connectGroupUrl(user, group)`
  and `/oauth/group-callback`. The OAuth client finds the group's host from its
  DID, so this already works for any host. The group's session is what keeps it
  in the person's list: `/api/groups` already merges in `auth.groupsOf(user)`.
- **New `GET /api/group-lookup?q=`** (built outside `/api/groups/*`, so the
  per-group membership middleware never takes `lookup` for a group DID):
  - It resolves the input to a DID: a DID as is; a handle through
    `auth.resolveHandle`; a URL by trying its path segments in order.
  - It reads the DID document's PDS endpoint, which is the group's host.
  - It reads the public `org.atgrp.declaration` (`com.atproto.repo.getRecord`
    on that host) to tell whether the account is a group.
  - Best effort, it reads the name and avatar from the group's public `meta`
    `about` record. Most groups keep `meta` private, so the preview often shows
    only the handle.
  - It returns `{ did, handle, host, displayName?, avatar?, isGroup, connected }`.
- **Remote fetches:** they go through the atproto resolver and OAuth client,
  which are expected to refuse private and local addresses. The builder checks
  this, and wraps any plain `fetch` the lookup adds with the same protection.
- **The connect callback** carries where it started (the tile or an invite) in
  the OAuth state:
  - **From the tile:** back to Home with `?connected=<did>`, which triggers the
    rising card.
  - **From accepting an invite:** to the group's page, as today.
  - **Not a member:** if the membership check after sign-in finds none, the
    session is signed out and the person returns to Home with
    `?error=notMember&group=<did>`.
  - **Cancelled or refused at the host:** the person returns to Home with
    `?error=groupSignIn&group=<did>`.
- **Old ledger space:** a group whose old `at.afterm.ledger` space doesn't exist
  counts as migrated with an empty ledger. `MigratingLedger` treats "space not
  found" as empty, instead of failing every open.
- **`leaveGroup`** resolves the group's host service DID (from its DID document
  and the host's `describeServer`) and proxies to `<that did>#atgrp`.
- **Web:**
  - `Home.tsx` gets a `GroupTiles` component that holds both tiles; the create
    tile reuses `CreateGroupForm`.
  - The input reuses `HandleInput`'s look where it fits.
  - New strings in `en.ts` and `es.ts`.
  - The CSS goes in `styles.css`, next to the group cards, with
    `[data-motion='off']` rules.

## Left to the builder

- The debounce delay and the minimum input length before a lookup.
- Which URL shapes to recognise beyond "a path segment that is a handle or a
  DID", and in what order.
- How "Not a group" reads when the account has no declaration. A group that
  skips its declaration can still be connected: the host's sign-in decides.
- Checking, against a real group on another host, that its sign-in accepts the
  group scope. The scope includes the old ledger space's read; if a host refuses
  it, ask for that permission only for groups that are still waiting to be
  migrated.
- How the avatar is served. It is a blob on the group's host, so getting it
  through `com.atproto.sync.getBlob` is a guess, and the initial is an
  acceptable fallback.
- Tests:
  - route tests for lookup, the callback outcomes and leave;
  - `MigratingLedger` with a missing space;
  - page tests for the tiles and every error state;
  - updated expectations wherever confirmations were written or deleted.
