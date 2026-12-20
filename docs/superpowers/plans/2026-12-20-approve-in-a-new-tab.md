# Approve a Group in a New Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Approving a group on its host happens in a new tab, while Afterm stays where it was and shows the outcome in place.

**Architecture:** One module in the web app, `approvals.tsx`, opens the tab during the press, keeps the state of every group being approved, and checks outcomes with `/api/groups`. The server sends every group sign-in to one page, `/connected`, which tells the other tabs through `BroadcastChannel`. The return places (`from`) and everything that reopened a page at a step are removed.

**Tech Stack:** Hono on Node 24, React, Vitest, `BroadcastChannel`, `window.open`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-20-approve-in-a-new-tab-design.md`. Where it differs from `2026-12-20-welcome-and-manage-groups-design.md`, the new one wins.

## Global Constraints

- The tab opens during the press, before any request, on our own page `/connecting`.
- `tab.opener = null` before the tab goes to the host.
- A group shows "Connected" only once `/api/groups` lists it with `connected: true`.
- An outcome is only used for a group this tab is tracking. `/connected` names a group only if it is in the person's own list.
- A new group is never created twice. Its retry posts connect with `setup: true`.
- Connecting writes nothing to a group unless `setup` is sent. This now also holds for a group's own Connect button and for invites.
- No host other than Afterm's own is asked before "Find my groups" is pressed.
- Changes are announced. An outcome never takes the focus from something still on the page, or clears what is typed.
- Signing in to Afterm itself stays in the same tab.
- Nothing moves with animations off (`[data-motion='off']`) or `prefers-reduced-motion`.
- New text goes in both `en.ts` and `es.ts`. Spanish uses voseo, and "servidor" for host.
- No new dependencies. No DIDs, group names or tokens in new logs.

## Review Focus

- The new tab is closed without approving: the group keeps waiting, with Open again and Cancel. (Task 2)
- The browser blocks the tab: a link to the host shows, and works. (Task 2)
- The person comes back before the message arrives, or it never does: the group turns to Connected from `/api/groups`. (Task 2)
- Two groups are being approved at once: each outcome reaches its own group. (Task 2)
- The Afterm tab is reloaded after a group was created: it offers Try again, and an approval that arrives later still counts. (Tasks 2 and 4)

## Files

- `apps/server/src/auth/state.ts`, `auth/oauth.ts`, `routes/app.ts`: no `from`; one return page.
- `apps/web/src/approvals.tsx` (new): opening, tracking, outcomes. Replaces `connect.ts`.
- `apps/web/src/created-group.ts` (new): the group created but not finished, moved out of `connect.ts`.
- `apps/web/src/GroupTab.tsx` (new): the pages `/connecting` and `/connected`.
- `apps/web/src/ApprovalStatus.tsx` (new): what a group says while it is approved.
- The existing pages use these instead of redirects.

---

### Task 1: One return page on the server

**Files:**
- Modify: `apps/server/src/auth/state.ts`, `apps/server/src/auth/oauth.ts`, `apps/server/src/routes/app.ts`
- Test: `apps/server/src/auth/state.test.ts`, `auth/oauth.test.ts`, `routes/app.test.ts`

**Interfaces:**
- Produces: `POST /api/groups` takes `{ name, handle }`; `POST /api/groups/:group/connect` takes `{ setup? }`. Answers stay as they are. `from` is ignored.
- Produces: `/oauth/group-callback` redirects to `/connected?connected=<did>`, `/connected?error=<code>&group=<did>` or `/connected?error=group`. Codes: `notMember`, `groupSignIn`, `groupNotReady`, `group`.
- Produces: `auth.failedGroup(e: unknown, user: string): { group: string; isNew: boolean } | null`, replacing `failedGroupState`. It also covers errors `finishGroup` throws itself.

- [ ] **Step 1: Write the failing tests**
  - Callback:
    - a connected group returns `connected`, from connect, create and an accepted invite
    - a cancelled connect returns `groupSignIn`; a cancelled create, or connect with `setup`, returns `groupNotReady`
    - a non-member returns `notMember`, and the session is dropped
    - failed setup, or no session to restore, on a new group or with `setup` returns `groupNotReady`, and the session is kept
    - a failed membership check without `setup` returns `error=group&group=`, and the session is dropped
    - the host signing in to another group returns the code for the group that was asked for, and writes nothing
    - a state for another user returns `error=group` with no `group`
    - signed out still returns `/?error=login`
  - `connecting writes nothing without setup`: for an admin, from the group's page and after an invite.
  - `state from before the change still decodes`: `from: 'home'`, and a `create` or `connect` state without `group`.

- [ ] **Step 2: Run** `npx vitest run apps/server`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** Remove `From`, `isFrom` and `RETURN_PAGE`. A connect runs `setupGroup` only with `setup`, and only for an admin.

- [ ] **Step 4: Run** `npx vitest run apps/server && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `refactor: return every group sign-in to one page`

---

### Task 2: Approvals, and the new tab's pages

**Files:**
- Create: `apps/web/src/approvals.tsx`, `apps/web/src/created-group.ts`, `apps/web/src/GroupTab.tsx`
- Modify: `apps/web/src/api.ts`, `router.ts`, `App.tsx`, `i18n/en.ts`, `i18n/es.ts`, `styles.css`
- Test: `apps/web/src/approvals.test.tsx`, `apps/web/src/group-tab.test.tsx`

**Interfaces:**
- Consumes: Task 1's routes and codes
- Produces, in `approvals.tsx`:

```ts
export type Problem = 'NotAMember' | 'GroupSignIn' | 'GroupNotReady' | 'GroupFailed';
export type Approval =
  | { kind: 'opening' }
  | { kind: 'waiting'; link?: string }   // link: the tab was blocked
  | { kind: 'connected'; group: GroupInfo }
  | { kind: 'failed'; problem: Problem }
  | { kind: 'error'; error: unknown };   // our own request failed
export function ApprovalsProvider(p: { children: ReactNode }): ReactNode;
export function useApprovals(): {
  of: (group: string) => Approval | undefined;
  connect: (group: string, opts?: { setup?: true; host?: string }) => void;  // also Open again and Try again
  accept: (invite: Invite) => void;
  create: (name: string, handle: string, place: Place) => Promise<string>;  // the DID; rejects if not created
  cancel: (group: string) => void;
  revision: number;   // grows when a group connects: pages load their groups again
};
export type Outcome = { group: string; problem?: Problem };
export function announce(outcome: Outcome): void;   // for /connected
```

- Produces, in `created-group.ts`: `Place = 'welcome' | 'groups' | 'new'`; `createdGroup.list()`, `.find(did)`, `.get(place)`, `.set(group, place)`, `.clear(did?)`; a list keyed by DID, as two new groups can wait at once
- Produces: `paths.connecting = '/connecting'`, `paths.connected = '/connected'`, routes `{ page: 'connecting' }`, `{ page: 'connected' }`

How it behaves:

- The channel is `afterm.groups`.
- `connect` remembers `setup` per group, so trying again sends it without the caller asking. A group in `createdGroup` starts as `failed` with `GroupNotReady` and `setup`, so it is tracked after a reload.
- An outcome counts for a tracked group in any state, and a problem replaces `connected`: the host may list the group just before refusing it.
- `connected` without a problem asks `/api/groups`. If the group isn't connected there, or that fails, nothing changes.
- When the page is shown or focused, and any group is waiting or failed, it asks `/api/groups` once. Only `connected: true` changes anything.
- `cancel` stops tracking. A group in `createdGroup` goes back to `failed` with `GroupNotReady` instead, so it can still be finished. Approving later still connects the group on the server, so it shows the next time groups load.
- Without `BroadcastChannel`, the check on focus is enough.
- When the host is known, the tab opens on `/connecting?host=<host>`. The page shows it only if it is a plain host name, with an optional port.
- Signing out, or a 401 from `/api/me`, forgets everything.

English copy, under `approval`:

- `taking(host)`: Taking you to {host}…
- `takingUnnamed`: Taking you to the group’s host…
- `connected(name)`: {name} is connected
- `connectedUnnamed`: Your group is connected
- `notConnected`: The group isn’t connected
- `closeTab`: You can close this tab.
- `seeAfterm`: Go back to Afterm.at to try again.
- `goTo`: Go to Afterm.at
- `waiting`: Waiting for you to approve it in the other tab
- `openAgain`: Open again
- `cancel`: Cancel
- `blocked`: The new tab isn’t open. (It also shows when the person closed the tab.)
- `openHost`: Open the group’s host

- [ ] **Step 1: Write the failing tests**
  - `approvals.test.tsx`, with a fake `window.open` and `BroadcastChannel`:
    - `opens the tab before asking the server`
    - `cuts the link before the tab goes to the host`: `opener` is `null` when `location.replace` is called.
    - `closes the tab when the request fails`, and tells the error; a failed `create` rejects and tracks nothing.
    - `shows a link when the tab is blocked`
    - `connects only once the server says so`: an announced group that `/api/groups` doesn't list as connected keeps waiting.
    - `ignores groups it isn't tracking`
    - `follows two groups at once`
    - `a later problem replaces connected`
    - `checks when the page is shown again`
    - `tries a new group again with setup`: after `GroupNotReady`, after Open again, and after a reload.
    - `a created group without a url is not ready`, and its tab closes.
    - `keeps what it knows when the page changes`: the same state after going from Home to Manage groups.
    - `cancelling stops waiting`; for a group just created, it offers Try again.
    - `forgets everything on sign-out`
  - `group-tab.test.tsx`:
    - `/connecting says where it goes`, with a link to Afterm. Without a host, or with one that isn't a host name, it shows the general text.
    - `/connected announces and closes`: one message, then `window.close()`.
    - `names the group only from the person's list`; otherwise the text has no name.
    - `tells each problem`: the four codes; an unknown code or no parameters show the general text and announce nothing.
    - `leaves the address clean`
    - Neither page loads Home's data or shows the sidebar.

- [ ] **Step 2: Run** `npx vitest run apps/web/src/approvals.test.tsx apps/web/src/group-tab.test.tsx`. Expected: FAIL, modules not found.

- [ ] **Step 3: Implement.** `ApprovalsProvider` goes around `Shell` in `App.tsx`; the two new pages are outside it. `connect.ts` stays until Task 4.

- [ ] **Step 4: Run** `npx vitest run apps/web && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Try it** in Chromium with mocked answers and a host page that sends `Cross-Origin-Opener-Policy: same-origin`: the host has no `opener`, the message arrives, the tab closes. Once more with `window.open` blocked.

- [ ] **Step 6: Commit** `feat: approve groups in a new tab`

---

### Task 3: Connect in place

**Files:**
- Create: `apps/web/src/ApprovalStatus.tsx`
- Modify: `apps/web/src/FoundGroups.tsx`, `ConnectGroup.tsx`, `ManageGroups.tsx`, `GroupTiles.tsx`, `useGroup.tsx`, `Home.tsx` (invites and its group list), `i18n/en.ts`, `i18n/es.ts`, `styles.css`
- Test: `found-groups.test.tsx`, `group-tiles.test.tsx`, `manage-groups.test.tsx`, `group.test.tsx`, `pages.test.tsx`

**Interfaces:**
- Consumes: `useApprovals` (Task 2)
- Produces: `<ApprovalStatus group={GroupInfo & { host?: string }} />`: waiting, the blocked link, or the problem, each with its buttons. Nothing when the group isn't tracked or is connected. It has no live region: the caller has one that stays in place.
- Produces: `<FoundList groups={FoundGroup[]} />`, `<ConnectGroup groups={GroupInfo[]} onConnected?={(g: GroupInfo) => void} />`

English copy that changes:

- `tiles.footnote`: Connect opens the group’s host in a new tab, for you to approve.
- `welcome.foundText`: Connect the ones you want here. Each opens its host in a new tab, for you to approve.
- `tiles.unfinished(host, name)`, `tiles.notMember(name)` and `tiles.notReady(name)` stay.

- [ ] **Step 1: Write the failing tests**
  - Found list and Manage groups' rows:
    - `waits in its own row`: the row says it waits, with Open again and Cancel. The other rows' buttons still work.
    - `turns to Connected in place`: the row stays where it was, in the live region.
    - `tells what went wrong in its row`, with Try again, except for `NotAMember`.
    - `Cancel brings Connect back`
  - Connect form: `shows the same under the group it found`; `keeps the input`; `calls onConnected once`.
  - Focus: `goes to what replaced a button that is gone`, from Connect to Open again, and from Cancel to Connect. `stays on anything else`.
  - Manage groups: `loads the groups again when one connects`; a group just connected is marked, with its Settings link.
  - A group's page: `loads when it connects`.
  - Invites: `accepting opens the group's page once connected`; while waiting, the invite says so.

- [ ] **Step 2: Run** `npx vitest run apps/web`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** Remove `SignInProblem`, `connectInitial`, `connectOptions` and `TilesInitial` once nothing uses them.

- [ ] **Step 4: Run** `npx vitest run apps/web && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: show a group's approval where it was started`

---

### Task 4: Create and the welcome screen stay in place

**Files:**
- Modify: `apps/web/src/CreateGroupForm.tsx`, `NewGroup.tsx`, `GroupTiles.tsx`, `Home.tsx`, `Welcome.tsx`, `WelcomeFind.tsx`, `WelcomeAdd.tsx`, `App.tsx`, `i18n/index.tsx`, `i18n/en.ts`, `i18n/es.ts`
- Delete: `apps/web/src/connect.ts`
- Test: `welcome.test.tsx`, `group-tiles.test.tsx`, `pages.test.tsx`, `manage-groups.test.tsx`

**Interfaces:**
- Consumes: Tasks 2 and 3
- Produces: `<CreateGroupForm place={Place} onConnected={(g: GroupInfo) => void} className? note? back? />`
- Produces: `welcomeSteps({ seen, search, assistants, groups, invites, otherReturn, unfinished })`, with `unfinished: boolean` in place of `returned`

English copy that changes:

- `welcome.approve`: You’ll approve it on the group’s host, in a new tab.
- `newGroup.waitingTitle(name)`: {name} was created

- [ ] **Step 1: Write the failing tests**
  - Create form:
    - `shows the group waiting once it is created`: the title, its `ApprovalStatus`, and Back, which starts over with an empty form.
    - `keeps the form when creating fails`: `HandleTaken` shows under the form, with what was typed.
    - `never creates it twice`: after Open again, a refusal and a reload, `/api/groups` is posted once.
    - `/groups/new` opens the group's page once connected. Manage groups marks it in the list.
  - Welcome:
    - `stays open through it all`: find, connect two groups at once, start one, assistant, Done. The address never changes, and the search runs once.
    - `marks the groups connected here` in the list found, which keeps its order and its count.
    - `says the new group is ready` in the add step, with Continue. If the person moved to another step, it doesn't move them back.
    - `keeps what is typed in one form when another group connects`
    - `closing it while a group waits`: marked seen; the group then shows on Home once connected.
    - `opens at the add step for a group created but not finished`, after a reload.
  - Home no longer reads `?welcome=`, `?connected=` or `?group=`, and tells only `?error=login`.

- [ ] **Step 2: Run** `npx vitest run apps/web`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** Remove `Returned`, `readReturned`, `readSignIn`, `connecting`, `welcomeAdded`, `useShownAgain`, `useConnect`, and the tests of behaviour that is gone; list those in the report. The 5-second limit on showing the welcome screen stays.

- [ ] **Step 4: Run** `npm test && npm run typecheck`, and `grep -rn "welcome=\|welcomeAdded\|afterm.connecting" apps`. Expected: PASS, and no matches.

- [ ] **Step 5: Commit** `feat: keep the welcome screen open while groups are approved`

---

### Task 5: Docs and a full check

**Files:**
- Modify: `apps/server/src/storage/README.md`, `docs/e2e.md`, `docs/superpowers/specs/2026-12-20-welcome-and-manage-groups-design.md`, `README.md` if it describes connecting
- Check: what the privacy page says the browser keeps

- [ ] **Step 1: Update the docs.** The older design points to the new one under "Approving on a group's host" and in "How it works". In `docs/e2e.md`, scenario 11 covers: approve, refuse, close the tab, block the tab, two at once, and reload after creating.

- [ ] **Step 2: Look at it** in Chromium with mocked answers, at 1280, 390 and 320 px, in English and Spanish: each state in the found list, the connect form, the create form, Manage groups, a group's page, an invite, and both new pages. Once more with animations off.

- [ ] **Step 3: Run** `npm test && npm run typecheck`. Expected: PASS.

- [ ] **Step 4: Commit** `docs: describe approving groups in a new tab`

- [ ] **Step 5: Check with the owner's account,** on the local server: find, connect, refuse, start. It signs in at real hosts, and starting a group makes a real one.

- [ ] **Step 6: Check on phones** before release: Safari on an iPhone and Chrome on Android. A phone can't reach the local server's sign-in, so this needs a deployed copy and the owner's go-ahead.

- [ ] **Step 7: With the owner's go-ahead,** push and update PR #14, then ship as Task 7 of `2026-12-20-welcome-and-manage-groups.md` says.
