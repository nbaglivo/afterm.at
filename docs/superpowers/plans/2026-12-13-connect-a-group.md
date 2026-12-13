# Connect a group from any host Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** People connect a group from any atproto group host by its handle, DID or link, from two tiles on Home ("Start a new group", "Connect a group"), and Afterm stops writing `org.atgrp.confirmation` records.

**Architecture:**
- A new server module, `GroupFinder`, turns what the person typed into a group: its DID, handle, host, whether it declares itself a group, and its name and avatar when they are public. It also finds a group's host service DID, which `leaveGroup` uses.
- Connecting reuses the existing per-group OAuth (`connectGroupUrl` and `/oauth/group-callback`). The OAuth state now says where the flow started and which group it is for, so the callback can send the person back to Home with the right outcome.
- The web app gets a `GroupTiles` component on Home.

**Tech Stack:**
- Server: Node and TypeScript, Hono, `@atproto/oauth-client-node`, `@atproto-labs/fetch-node` (`safeFetchWrap`).
- Web: React and Vite.
- Tests: Vitest, run with `npm test` from the repo root.

**Spec:** `docs/superpowers/specs/2026-12-13-connect-a-group-design.md`

## Global Constraints

- Afterm never writes or deletes `org.atgrp.confirmation`.
- Nothing is written to the group, or to the person's repo, when they connect.
- No "Ask to join". No "Remove from Afterm".
- Groups on other hosts must serve `org.atgrp.*` names. `fyi.opensocial` applies only to the configured host.
- Motion uses 0.3 s `cubic-bezier(.3, .7, .3, 1)`:
  - tile widths change through `flex-grow`;
  - forms and the preview unfold with `grid-template-rows: 0fr → 1fr`;
  - content fades in and drops 4 px after a 0.1 s delay;
  - the new card rises (`translateY(10px) scale(.98)` to rest, 0.45 s).

  Nothing moves under `[data-motion='off']` or `prefers-reduced-motion: reduce`.
- Every new string goes in both `apps/web/src/i18n/en.ts` and `es.ts`.
- Conventional commits, lowercase, one logical change each, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Stage only the files the task touches. Never stage `.DS_Store`, `.claude/`, or the untracked `docs/atmosphere-groups.md` or `docs/plans/`.

## Review Focus

- **Loose input:** a handle typed with a leading `@`, capitals or surrounding spaces, or a URL with a trailing slash or a query, still finds the group. Pinned in Task 3.
- **Typing fast:** a slow lookup that answers after a newer one must not replace the newer preview. Pinned in Task 6.
- **Lookups that point inside the network:** in production, a handle whose domain points at a private or loopback address is refused, and nothing is fetched there. Pinned in Task 3 (the fetch is injected) and checked in Task 7.
- **A host that hangs:** a lookup times out within 5 s and shows the host-unreachable message, so the spinner doesn't run forever. Pinned in Tasks 3 and 4.
- **An account that isn't a group:** a person's own handle shows "This doesn't look like a group", and Connect stays enabled because the host's sign-in decides. Pinned in Task 6.

---

### Task 1: Stop writing confirmations

**Files:**
- Modify: `apps/server/src/storage/host.ts`: `acceptInvite` and `leaveGroup`.
- Modify: `apps/server/src/auth/scopes.ts`: drop the confirmation line from `personalScope`.
- Modify: `apps/server/src/storage/names.ts`: drop `confirmation` from `Names` and `namesFor`.
- Test: `apps/server/src/storage/host.test.ts`, plus any scope assertions in `apps/server/src/auth/oauth.test.ts`.

**Interfaces:**
- Produces: `acceptInvite` makes exactly one call, the `requestJoin`. `leaveGroup` makes exactly one call, the `leaveGroup`.

- [ ] **Step 1: Update the tests.**
  - `'accepts an invite with requestJoin only'`: `calls.map(c => c.nsid)` equals `['org.atgrp.requestJoin']`.
  - `'leaves with leaveGroup only'`: it equals `['org.atgrp.leaveGroup']`.
  - Delete `'still joins when the PDS cannot write the confirmation'`.
  - Scope test: `personalScope(namesFor('org.atgrp'))` does not contain `'confirmation'`.
  - Keep `'never counts a confirmation as membership'`, which reads records with a literal collection string.
- [ ] **Step 2:** `npm test -- apps/server/src/storage/host.test.ts apps/server/src/auth`. Expected: the new assertions fail.
- [ ] **Step 3:** Remove the confirmation `putRecord` and `deleteRecord` calls (and their comments), the scope line, and `Names.confirmation`. Fix the compile errors that follow.
- [ ] **Step 4:** Run `npm test` and `npm run typecheck`. Expected: both pass.
- [ ] **Step 5:** Commit `fix: stop writing group confirmations`.

### Task 2: A missing old ledger space counts as an empty ledger

**Files:**
- Modify: `apps/server/src/storage/ledger.ts` (`MigratingLedger.migrate`).
- Test: `apps/server/src/storage/ledger.test.ts`.

**Interfaces:**
- Produces: `isMissingSpace(e: unknown): boolean`, exported from `ledger.ts`. It is true for a `StorageError` with `status === 404`, or with `error` equal to `'SpaceNotFound'` or `'RecordNotFound'`.

- [ ] **Step 1: Write the failing tests.**
  - `'treats a missing old space as an empty ledger and marks the group migrated'`:
    - the legacy reader rejects with `new StorageError(404, 'SpaceNotFound', 'x')`;
    - `list()` resolves to `[]`;
    - a second `list()` doesn't call the reader again.
  - `'still fails and retries on other errors'`: a reader rejecting with `StorageError(502, 'UpstreamFailure', …)` makes `list()` reject.
- [ ] **Step 2:** `npm test -- apps/server/src/storage/ledger.test.ts`. Expected: the first test fails.
- [ ] **Step 3:** In `migrate`, catch `isMissingSpace(e)` and then `this.db.markMigrated(s.group)`. Rethrow anything else.
- [ ] **Step 4:** Run the same command. Expected: it passes.
- [ ] **Step 5:** Commit `fix: open groups that never had a ledger space`.

### Task 3: GroupFinder

**Files:**
- Create: `apps/server/src/groups/finder.ts`
- Test: `apps/server/src/groups/finder.test.ts`

**Interfaces:**
- Produces:
  - `parseGroupInput(q: string): string[]`: the candidates to try, in order (DIDs or handles).
  - `type Identity = { did: string; handle?: string; pds: string }`
  - `type GroupLookup = { did: string; handle?: string; host: string; displayName?: string; avatar?: string; isGroup: boolean }`. `host` is the hostname of `pds`.
  - `class GroupFinder`:
    - `constructor(deps: { resolve: (id: string) => Promise<Identity>; fetch: typeof fetch })`
    - `lookup(q: string): Promise<GroupLookup | null>`: `null` when no candidate resolves.
    - `hostServiceDid(group: string): Promise<string>`
- Consumes: nothing from earlier tasks.

- [ ] **Step 1: Write the failing tests** for `parseGroupInput`:
  - `' @Flatmates.Groups.Example.com '` gives `['flatmates.groups.example.com']`.
  - `'did:plc:abc'` gives `['did:plc:abc']`.
  - `'https://zeens.example/g/flatmates.groups.example.com/?x=1'` gives `['flatmates.groups.example.com']`. Of the URL's path segments, keep those that are a DID or a valid handle (at least one dot, label characters only). The URL's own hostname goes last.
  - `'https://group.example/profile/did:plc:abc'` gives `['did:plc:abc', 'group.example']`.
  - `''` and `'not a handle'` give `[]`.
- [ ] **Step 2: Write the failing tests** for `GroupFinder`, with a fake `resolve` and a fake `fetch` keyed by URL:
  - `'finds a group with a public about record'`:
    - fetch replies 200 to `https://pds.test/xrpc/com.atproto.repo.getRecord?repo=<did>&collection=org.atgrp.declaration&rkey=self`;
    - fetch replies 200 with `{ value: { displayName: 'Flatmates', avatar: { ref: { $link: 'bafy' } } } }` to `com.atproto.space.getRecord` for `space=at:space/<did>/org.atgrp.meta/self`, `repo=<did>`, `collection=org.atgrp.about`, `rkey=self`;
    - the result equals `{ did, handle, host: 'pds.test', displayName: 'Flatmates', avatar: 'https://pds.test/xrpc/com.atproto.sync.getBlob?did=<did>&cid=bafy', isGroup: true }`.
  - `'still finds a group whose meta is private'`: the about fetch answers 401, and the result has no `displayName` and no `avatar`.
  - `'marks an account without a declaration as not a group'`: the declaration fetch answers 400 `RecordNotFound`, and `isGroup` is `false`.
  - `'tries the next candidate when one does not resolve'` and `'returns null when none resolves'`.
  - `'throws UpstreamFailure when the host does not answer'`: fetch rejects with `TypeError`, and `lookup` rejects with `StorageError` `{ status: 502, error: 'UpstreamFailure' }`.
  - `'hostServiceDid reads describeServer at the group PDS'`: it returns `'did:web:groups.example.com'`.
- [ ] **Step 3:** `npm test -- apps/server/src/groups`. Expected: fails (the module doesn't exist).
- [ ] **Step 4:** Implement `finder.ts`. Use `spaceRef` from `storage/names.ts` for the meta space ref. A `resolve` failure counts as "didn't resolve". A `fetch` failure becomes `UpstreamFailure`.
- [ ] **Step 5:** Run the same command. Expected: it passes.
- [ ] **Step 6:** Commit `feat: find a group from a handle, did or link`.

### Task 4: Lookup route, leaving through the group's own host, wiring

**Files:**
- Modify: `apps/server/src/auth/oauth.ts`. Add to `AuthService` and `Auth`: `resolveIdentity(id: string): Promise<Identity>`, using `personal.identityResolver.resolve(id)` and the DID document's `#atproto_pds` service endpoint.
- Modify: `apps/server/src/storage/host.ts`. `leaveGroup(s: PersonalSession, group: string, hostDid?: string)` proxies to `${hostDid ?? own host did}#atgrp`.
- Modify: `apps/server/src/storage/types.ts`, the `GroupStorage.leaveGroup` signature, to match. Pass `hostDid` through `apps/server/src/storage/cached.ts:66` and `MemoryStorage.leaveGroup` in `apps/server/src/routes/fakes.test-util.ts:87`.
- Modify: `apps/server/src/routes/app.ts`: a new `finder: GroupFinder` dependency, `GET /api/group-lookup`, and the leave route.
- Modify: `apps/server/src/index.ts`. Build `GroupFinder` with `resolve: (id) => auth.resolveIdentity(id)`. For `fetch`:
  - when `config.publicUrl` starts with `https:`: `safeFetchWrap({ fetch: globalThis.fetch, timeout: 5000, allowImplicitRedirect: true })`;
  - otherwise (local dev): plain `fetch` with `AbortSignal.timeout(5000)`.
- Modify: `apps/server/src/routes/fakes.test-util.ts` (`FakeAuth.resolveIdentity`).
- Test: `apps/server/src/routes/app.test.ts`, `apps/server/src/storage/host.test.ts`.

**Interfaces:**
- Consumes: `GroupFinder`, `Identity` and `GroupLookup` (Task 3).
- Produces:
  - `GET /api/group-lookup?q=` answers 200 with `GroupLookup & { connected: boolean }`, where `connected` comes from `auth.groupsOf(user)`.
  - It answers 404 `{ error: 'GroupNotFound' }`, and 502 `{ error: 'UpstreamFailure' }` when `StorageError` propagates.
  - Web uses this route in Task 6. The route sits outside `/api/groups/*` on purpose, so the member middleware never sees it.

- [ ] **Step 1: Write the failing route tests.** Use a fake finder passed into `createApp`.
  - `'looks a group up and says whether it is connected'`.
  - `'answers GroupNotFound when nothing resolves'`.
  - `'needs a signed-in user'`: 401 with no cookie.
  - `'leaves through the group host'`: the leave route calls `storage.leaveGroup` with the `hostServiceDid` result.
- [ ] **Step 2: Write the failing host test** `'leaves through the given host'`: the call's `atproto-proxy` header is `did:web:other.test#atgrp`.
- [ ] **Step 3:** `npm test -- apps/server/src/routes apps/server/src/storage/host.test.ts`. Expected: fails.
- [ ] **Step 4:** Implement it. In the leave route, if `hostServiceDid` throws, fall back to `undefined` (the configured host).
- [ ] **Step 5:** Run `npm test` and `npm run typecheck`. Expected: both pass.
- [ ] **Step 6:** Commit `feat: look up groups on any host, and leave through their own host`.

### Task 5: The connect callback knows where it started

**Files:**
- Modify: `apps/server/src/auth/state.ts`. `AppState`'s connect member becomes `{ kind: 'connect'; user: string; group?: string; from?: 'home' }`, and `decodeState` keeps `group` and `from` when they are strings.
- Modify: `apps/server/src/auth/oauth.ts`:
  - `connectGroupUrl(user: string, group: string, from?: 'home')`;
  - `finishGroup` returns `{ group: string; created: boolean; from?: 'home' }`;
  - new `dropGroup(user: string, group: string): Promise<void>`, which revokes that group session and deletes it from the store;
  - new `failedGroupState(e: unknown): AppState | null`, which reads `e.state` from `OAuthCallbackError` and decodes it, or returns `null`.
- Modify: `apps/server/src/routes/app.ts`:
  - `POST /api/groups/:group/connect` reads `{ from }` from the body and passes `'home'` only when it equals `'home'`;
  - `/oauth/group-callback` handles the outcomes below.
- Modify: `apps/server/src/routes/fakes.test-util.ts`: `nextGroup` gains `from`, plus `dropGroup` and `failedGroupState`.
- Test: `apps/server/src/auth/state.test.ts`, `apps/server/src/routes/app.test.ts`.

**Interfaces:**
- Produces these callback redirects:
  - from `'home'` and a member: `${webUrl}/?connected=<did>`;
  - from `'home'` and not a member (`storage.membership` gives `null`): `dropGroup`, then `${webUrl}/?error=notMember&group=<did>`;
  - a failure whose `failedGroupState` is a connect from `'home'` with a `group`: `${webUrl}/?error=groupSignIn&group=<did>`;
  - everything else stays as today (`/groups/<did>`, or `/?error=group`).
- Web relies on the query parameters `connected`, `error=notMember`, `error=groupSignIn` and `group`.

- [ ] **Step 1: Write the failing tests.**
  - The state round-trips `{ kind: 'connect', user, group, from: 'home' }`. A `from` other than `'home'` is dropped.
  - Callback tests, one per redirect above. The "member, from invite" case still lands on `/groups/<did>`.
  - `'drops the group session of someone who is not a member'`: afterwards `auth.groupsOf(user)` doesn't contain the group.
- [ ] **Step 2:** `npm test -- apps/server/src/auth/state.test.ts apps/server/src/routes`. Expected: fails.
- [ ] **Step 3:** Implement it. `connectGroupUrl` always puts `group` in the state.
- [ ] **Step 4:** Run `npm test` and `npm run typecheck`. Expected: both pass.
- [ ] **Step 5:** Commit `feat: send a group connected from home back home with its outcome`.

### Task 6: Two tiles on Home

**Files:**
- Create: `apps/web/src/GroupTiles.tsx`
- Modify:
  - `apps/web/src/api.ts`: `GroupLookup` type, `lookupGroup(q: string)`, and `connect(group: string, from?: 'home')`, which posts `{ from }`;
  - `apps/web/src/Home.tsx`: render `GroupTiles`; read `connected`, `error` and `group` from the URL;
  - `apps/web/src/CreateGroupForm.tsx`: an optional `className` so the tile can drop the pink card look;
  - `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/es.ts`: a `tiles` section, plus `errors.NotAMember`, already present, reused;
  - `apps/web/src/i18n/index.tsx`: `REDIRECT_ERRORS` gains `notMember: 'NotAMember'` and `groupSignIn: 'GroupSignIn'`, and `errors.GroupSignIn` is added;
  - `apps/web/src/styles.css`: `.tiles-row`, `.add-slot`, `.add-slot.gone`, `.add-tile`, `.add-tile.open`, `.fold`, `.fold.in`, `.fold-fade`, `.card-rise`, `.card-new`, each with `[data-motion='off']` and `prefers-reduced-motion` overrides.
- Test: `apps/web/src/group-tiles.test.tsx`, `apps/web/src/pages.test.tsx` (Home).

**Interfaces:**
- Consumes:
  - `GET /api/group-lookup` (Task 4);
  - `POST /api/groups/:group/connect` with `{ from: 'home' }`, answering `{ url }` (Task 5);
  - the Home query parameters from Task 5.
- Produces: `GroupTiles({ groups: GroupInfo[]; initial?: { open: 'connect'; error?: RedirectError; group?: string } })`.

**Copy (en):**
- tiles: `'Start a new group'`, `'Connect a group'`
- input label: `'Its handle or a link to it'`
- host line: `'on {host}'`
- `'Connect'`, `'Open'`, `'Already in your groups'`
- `'This doesn’t look like a group'`
- `'No group answers to {input}. Check the spelling, or ask someone in the group for its handle.'`
- `'You didn’t finish signing in to {host}, so {name} isn’t connected.'`, with a `'Try again'` button
- footnote: `'Connect takes you to the group’s host to sign in, then back here. Nothing is added to the group.'`
- `NotAMember` when it comes from the redirect: `'You’re not in {name}.'`

Write `es.ts` to match, in the voseo the app already uses.

- [ ] **Step 1: Write the failing tests** in `group-tiles.test.tsx`, with fake timers and a mocked `fetch`:
  - `'opens one tile and hides the other'`: clicking "Connect a group" sets `aria-expanded="true"` on it, and the "Start a new group" slot has class `gone`.
  - `'looks the group up after 400 ms and shows the preview'`: typing `flatmates.groups.example.com` makes no request before 400 ms; after it, one `GET /api/group-lookup?q=flatmates.groups.example.com`, and then "Flatmates" and "on pds.test" show.
  - `'waits for 3 characters'`: `'fl'` makes no request.
  - `'ignores an older lookup that answers last'`: two lookups, the first answering after the second; the preview shows the second group.
  - `'shows Open for a group already connected'`: `connected: true` shows an "Open" link to `/groups/<did>`, and no Connect button.
  - `'notes an account that is not a group but keeps Connect'`.
  - `'says no group answers'`: 404 `GroupNotFound` shows the no-group message with the input.
  - `'says the host did not answer'`: 502 `UpstreamFailure`.
  - `'connects from home'`: clicking Connect posts `{ from: 'home' }` to `/api/groups/<did>/connect` and navigates to the returned `url` through `go`.
- [ ] **Step 2: Write the failing tests** in `pages.test.tsx` for Home:
  - `'shows both tiles with no groups'`.
  - `'opens the connect tile with the not-a-member message after the redirect'`: `?error=notMember&group=<did>`.
  - `'shows try again after an unfinished sign-in'`: `?error=groupSignIn&group=<did>`.
  - `'marks the newly connected card'`: `?connected=<did>` gives that card the class `card-new`, and the parameter is removed from the address.
- [ ] **Step 3:** `npm test -- apps/web`. Expected: the new tests fail.
- [ ] **Step 4:** Implement it.
  - The debounce is 400 ms and the minimum input is 3 characters.
  - Count requests with a sequence number, and keep only the latest one's answer.
  - Remove the "Start one" link from the empty state.
  - Measure the motion against the canvas prototype `NewTwoTiles` (https://claude.ai/artifact/4nUG8ToiN19D69tmzr9PkE#play-NewTwoTiles).
- [ ] **Step 5:** Run `npm test` and `npm run typecheck`. Expected: both pass.
- [ ] **Step 6:** Commit `feat: start or connect a group from two tiles on home`.

### Task 7: Check against a real host

**Files:**
- Modify: `apps/server/src/storage/README.md`: add a section, "Connecting groups from other hosts", recording what was checked and when.

- [ ] **Step 1:** Run `npm run dev:server` and `npm run dev:web`. Connect a group on a host other than group.nbaglivo.dev; ask Nico for one, or create one in the group-host console. Expected:
  - the preview shows the group;
  - the sign-in at its host accepts Afterm's group scope;
  - you land back on Home and the new card rises in;
  - the group opens with an empty ledger.

  If the host refuses the scope because it includes `space:at.afterm.ledger?skey=self&action=read`, stop and report to Nico before changing the scope.
- [ ] **Step 2:** Sign in at a group you're not a member of. Expected: Home shows "You're not in <name>.", and `auth.groupsOf` no longer has it.
- [ ] **Step 3:** With a production-like `PUBLIC_URL=https://…`, look up a handle whose `_atproto` DNS or well-known points at `127.0.0.1`. Expected: `GroupNotFound` or `UpstreamFailure`, and nothing reaches the local address.
- [ ] **Step 4:** Leave the connected group from its settings. Expected: the leave reaches its own host, and the group disappears from the list.
- [ ] **Step 5:** Commit `docs: record connecting groups from other hosts`.
