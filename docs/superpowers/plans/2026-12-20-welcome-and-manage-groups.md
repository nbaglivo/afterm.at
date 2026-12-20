# Welcome Screen and Manage Groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A welcome screen, shown once per account, finds, connects and starts groups and introduces assistants; a Manage groups page does the same later; Home goes back to balances and groups.

**Architecture:** The server remembers who has seen the welcome screen, and the group sign-in state records where the person left, so the callback returns them there. The search, found list, create form and connect form become shared web parts, used by a new `/groups` page and by a native `<dialog>` over Home.

**Tech Stack:** Node 24 running TypeScript directly, Hono, `node:sqlite`, React, Vitest with Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-20-welcome-and-manage-groups-design.md`

## Global Constraints

- Work on branch `worktree-find-my-groups` (PR #14), in its worktree. Never push or deploy without the owner's go-ahead.
- No host other than Afterm's own is asked before the person presses "Find my groups".
- Found groups never go in the database, logs, metrics or traces.
- Skipping the search saves no answer.
- Only known return places are accepted: `groups`, `welcome-find`, `welcome-add`. Anything else is ignored.
- A sign-in problem names a group only if this tab started that sign-in (`afterm.connecting`).
- A cancelled new group is retried, never created twice.
- The start and end of the search are announced, and nothing moves with animations off (`data-motion='off'`) or reduced motion.
- New text goes in both `en.ts` and `es.ts`. Spanish uses voseo, and "servidor" for host.
- No new dependencies.
- Commits: conventional, lowercase.

## Review Focus

- Someone presses the browser's Back on the host's page instead of Cancel: the dialog is there, and its buttons work again (Task 6).
- The search ends while the person types in the start or connect form: the form keeps its text and focus (Task 6).
- Someone returns from a host signed out, or finished the welcome screen in another tab: no dialog opens, and Home still tells the outcome (Task 5).
- Someone connects two found groups in a row: both rows say "Connected" (Task 6).
- The page is reloaded just after a return: the old result or error doesn't show again (Tasks 4 and 5).

## Files

- `apps/server/src/storage/welcome.ts`: who has seen the welcome screen.
- `apps/server/src/auth/state.ts`: where a sign-in started.
- `apps/web/src/group-search.ts`: the search as one hook, for the page and the dialog.
- `apps/web/src/connect.ts`: sending the browser to a host, and what this tab remembers about it.
- `apps/web/src/FoundGroups.tsx`: the offer and the found list.
- `apps/web/src/ConnectGroup.tsx`: the connect form, out of `GroupTiles.tsx`.
- `apps/web/src/ManageGroups.tsx`: the `/groups` page.
- `apps/web/src/Welcome.tsx`: the dialog, its step list and when it shows.
- `apps/web/src/WelcomeSteps.tsx`: the content of the three steps.

---

### Task 1: Remember who has seen the welcome screen

**Files:**
- Create: `apps/server/src/storage/welcome.ts`
- Modify: `apps/server/src/storage/ledger-db.ts` (version 4 block), `apps/server/src/routes/app.ts`, `apps/server/src/index.ts`
- Test: `apps/server/src/storage/welcome.test.ts`, `apps/server/src/routes/app.test.ts`

**Interfaces:**
- Produces: `class SqliteWelcome { constructor(db: DatabaseSync, now?: () => string); seen(user: string): boolean; markSeen(user: string): void }`
- Produces: `createApp` dep `welcome: Pick<SqliteWelcome, 'seen' | 'markSeen'>`
- Produces: `GET /api/welcome` and `PUT /api/welcome`, both returning `{ seen: boolean }`, 401 when signed out

- [ ] **Step 1: Write the failing tests**

```ts
// welcome.test.ts
it('is seen once marked, per person', () => {
  const w = new SqliteWelcome(openDatabase(':memory:'));
  expect(w.seen('did:plc:alice')).toBe(false);
  w.markSeen('did:plc:alice');
  w.markSeen('did:plc:alice');
  expect(w.seen('did:plc:alice')).toBe(true);
  expect(w.seen('did:plc:bob')).toBe(false);
});
```

  In `app.test.ts`:
  - `remembers the welcome screen was seen`: GET gives `{ seen: false }`, PUT `{}` gives `{ seen: true }`, then GET gives `{ seen: true }`; another person still gets `false`.
  - `needs a signed-in user for the welcome screen`: both give 401.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/storage/welcome.test.ts apps/server/src/routes/app.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** Version 4 hasn't shipped, so add the table to its existing block and leave `user_version` at 4. `markSeen` keeps the first date.

```sql
CREATE TABLE welcome_seen (
  user_did TEXT PRIMARY KEY,
  seen_at TEXT NOT NULL
);
```

- [ ] **Step 4: Run** `npx vitest run apps/server && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Update the local test database.** `apps/server/.data/afterm.db` is already on version 4. Run the same `CREATE TABLE` on it once, with `node:sqlite`. Nothing is deleted, and the local sign-in stays.

- [ ] **Step 6: Commit** `feat: remember who has seen the welcome screen`

---

### Task 2: Return to where a group sign-in started

**Files:**
- Modify: `apps/server/src/auth/state.ts`, `apps/server/src/auth/oauth.ts`, `apps/server/src/routes/app.ts`
- Test: `apps/server/src/auth/state.test.ts`, `apps/server/src/routes/app.test.ts`

**Interfaces:**
- Produces, in `state.ts`:

```ts
export type From = 'groups' | 'welcome-find' | 'welcome-add';
export const isFrom: (v: unknown) => v is From;
export type AppState =
  | { kind: 'login'; nonce: string }
  | { kind: 'create'; user: string; group?: string; from?: From }
  | { kind: 'connect'; user: string; group?: string; from?: From; setup?: true };
```

- Produces, in `AuthService`:
  - `createdGroupUrl(user: string, group: string, from?: From): Promise<string>`
  - `connectGroupUrl(user: string, group: string, opts?: { from?: From; setup?: boolean }): Promise<string>`
  - `finishGroup(...)`: `Promise<{ group: string; created: boolean; from?: From; setup?: true }>`
- Produces: `POST /api/groups` also takes `from`; `POST /api/groups/:group/connect` takes `{ from?, setup? }`
- Produces, the callback's redirects. `BASE` is `/groups?` for `groups`, `/?welcome=find&` for `welcome-find`, `/?welcome=add&` for `welcome-add`:
  - connected: `BASE` + `connected=<did>`
  - not a member: `BASE` + `error=notMember&group=<did>`
  - connect not finished: `BASE` + `error=groupSignIn&group=<did>`
  - new group not approved: `BASE` + `error=groupNotReady&group=<did>`
  - failed after the sign-in: `BASE` + `error=group&group=<did>`
  - group created from `groups` or without `from`: `/groups/<did>`, as today

- [ ] **Step 1: Write the failing tests**
  - `state.test.ts`, `keeps where a sign-in started`: each `From` survives encode and decode, for `create` and `connect`.
  - `state.test.ts`, `reads home as groups`: a raw state with `from: 'home'` decodes to `from: 'groups'`.
  - `state.test.ts`, `drops an unknown place`: `from: 'https://evil.example'` decodes without `from`.
  - `app.test.ts`, change the "connecting from home" tests to run for all three places, checking each redirect listed above.
  - `returns a new group to the welcome screen`: `created: true, from: 'welcome-add'` runs `setupGroup`, then redirects to `/?welcome=add&connected=<did>`.
  - `opens a new group's page when started from groups`: redirects to `/groups/<did>`.
  - `says a new group was not approved`: a failed `create` state with a group and `welcome-add` redirects with `error=groupNotReady`.
  - `sets up a retried group for its admin`: `setup: true` runs `setupGroup` for an admin, and not for a plain member.
  - `writes nothing to a group connected without setup`: `setupGroup` isn't called, even for an admin.
  - `ignores an unknown place`: `{ from: 'elsewhere' }` on both routes reaches auth without `from`.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/auth/state.test.ts apps/server/src/routes/app.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** `createdGroupUrl` always puts the group in the state. A failed state is used only if its `user` is the signed-in user. The membership check that runs today for `from: 'home'` runs for every connect with a `from`. If setup fails, the session is kept, as today for a new group.

- [ ] **Step 4: Run** `npx vitest run apps/server && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: return to where a group sign-in started`

---

### Task 3: Share the search, the found list and the forms

Moves code without changing what people see, apart from the endings of the search.

**Files:**
- Create: `apps/web/src/group-search.ts`, `apps/web/src/connect.ts`, `apps/web/src/ConnectGroup.tsx`
- Modify: `apps/web/src/FoundGroups.tsx`, `apps/web/src/GroupTiles.tsx`, `apps/web/src/CreateGroupForm.tsx`, `apps/web/src/api.ts`, `apps/web/src/i18n/index.tsx`, `en.ts`, `es.ts`, `styles.css`
- Test: `apps/web/src/group-search.test.tsx`, `apps/web/src/connect.test.ts`, `apps/web/src/found-groups.test.tsx`, `apps/web/src/group-tiles.test.tsx`

**Interfaces:**
- Consumes: `From` values and redirects (Task 2)
- Produces, in `api.ts`: `type From`; `api.connect(group: string, opts: { from: From; setup?: true })`; `api.createGroup(name: string, handle: string, from?: From)`
- Produces, in `group-search.ts`:

```ts
export type SearchView =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'offer'; saving: boolean; error: unknown }   // `ask` and `off`
  | { kind: 'searching' }
  | { kind: 'done'; groups: FoundGroup[]; incomplete: boolean }
  | { kind: 'failed'; error: unknown };
export function useGroupSearch(): {
  view: SearchView;
  asked: boolean;        // the person pressed "Find my groups" on this visit
  start: () => void;     // saves the yes, then searches
  retry: () => void;     // searches again
};
```

- Produces, in `connect.ts`:
  - `connecting`, moved from `GroupTiles.tsx`
  - `welcomeAdded: { list(): { did: string; step: 'find' | 'add' }[]; add(did: string, step: 'find' | 'add'): void; clear(): void }`, in `sessionStorage` under `afterm.welcomeAdded`; no storage or junk reads as `[]`
  - `useConnect(from: From)`: as today, with `connect(group: string, opts?: { setup?: true }): void`
- Produces: `<FoundList groups={FoundGroup[]} connected={GroupInfo[]} from={From} />`. Connected groups come first, with "Connected" in place of the button.
- Produces: `<SearchStatus view={SearchView} />`: the searching and done states, with the spinner, then the check mark or the 0.
- Produces: `<ConnectGroup groups={GroupInfo[]} from={From} initial?: TilesInitial />` and `<CreateGroupForm className? from?: From />`
- Produces: `RedirectError` gains `'GroupNotReady'`, from `error=groupNotReady`

English copy, new keys:

- `found.searching`: Looking for your groups…
- `found.wait`: This can take up to 15 seconds.
- `found.foundTitle(n)`: We found {n} of your groups (one: We found 1 of your groups)
- `found.none`: No other groups found
- `found.connected`: Connected
- `found.retry`: Try again
- `errors.GroupNotReady`: Your new group was created, but it isn’t connected yet.
- `tiles.notReady(name)`: {name} was created, but it isn’t connected yet.

- [ ] **Step 1: Write the failing tests**
  - `group-search.test.tsx`: `asks no host before the yes is saved`; `offers again when turned off`; `searches on load when already on`; `keeps the offer when saving fails`, with the error; `tells a failed search and tries again`; `drops answers after it is gone`.
  - `connect.test.ts`: `keeps groups added in this tab`, in order and without repeats; `reads junk as nothing`.
  - `found-groups.test.tsx`: `marks connected groups`: a connected one shows first with "Connected" and no button. `says nothing was found`. `says some hosts did not answer`. The tests for 5 groups and "Show more", names, and recovery after Back stay.
  - `group-tiles.test.tsx`: `sends where it started`: both forms send the `from` they were given, and creating sets `afterm.connecting` to the new group. `retries a new group without creating it again`: with `GroupNotReady`, "Try again" posts `{ from, setup: true }` to connect, and nothing posts to `/api/groups`.

- [ ] **Step 2: Run** `npx vitest run apps/web`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** Home passes `from: 'groups'` until Task 4 moves it. The status sits in one `aria-live="polite"` region that stays in place from searching to done. Motion follows the mockup: the check mark pops and draws, and rows rise one by one.

- [ ] **Step 4: Run** `npx vitest run apps/web && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `refactor: share the group search, found list and forms`

---

### Task 4: Manage groups page, and a lighter Home

**Files:**
- Create: `apps/web/src/ManageGroups.tsx`
- Modify: `apps/web/src/router.ts`, `App.tsx`, `Home.tsx`, `Shell.tsx`, `AddExpense.tsx`, `GroupTiles.tsx`, `en.ts`, `es.ts`, `styles.css`, `README.md`
- Delete: `apps/web/src/AssistantsCard.tsx`
- Test: `apps/web/src/manage-groups.test.tsx`, `apps/web/src/pages.test.tsx`

**Interfaces:**
- Consumes: everything Task 3 produces
- Produces: `paths.groups = '/groups'`, route `{ page: 'groups' }`, `<ManageGroups />`

English copy:

- `manage.title`: Manage groups
- `manage.people(n)`: existing `home.people`
- `manage.settings`: Settings
- `home.manage`: Manage groups
- `home.noGroups`: No groups yet. Start one, or connect one you’re in.

- [ ] **Step 1: Write the failing tests**
  - `manage-groups.test.tsx`:
    - `shows the search, the tiles and your groups, in that order`
    - `offers the search after it was turned off`
    - `has no search without a directory`: the tiles and groups still show.
    - `lists groups with their people and settings`: a connected group links to `/groups/<did>/settings`; one that isn't has Connect.
    - `marks a group just connected`: `?connected=` marks its row, and leaves the address clean.
    - `opens the connect tile with what went wrong`: for `notMember`, `groupSignIn` and `groupNotReady`, and only if `afterm.connecting` matches; otherwise a banner that names no group.
    - `forgets the result on reload`: a second render shows neither the mark nor the error.
  - `pages.test.tsx`:
    - `home has no setup on it`: no offer, assistant card or tiles; "Manage groups" links to `/groups`; `/api/group-search` and `/api/found-groups` are never called.
    - `home points people without groups to manage groups`
    - `the sidebar links to manage groups`
    - `/groups/new still opens the new group page`
    - Move today's redirect tests from Home to the new page, and drop the assistant card's.

- [ ] **Step 2: Run** `npx vitest run apps/web/src/manage-groups.test.tsx apps/web/src/pages.test.tsx`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** One column, as in the mockup. The page uses `api.groups()` and `api.summary()`; a missing summary leaves out the number of people. "Start one" in `AddExpense.tsx` goes to `paths.groups`. In the README, assistants are linked from the welcome screen instead of Home.

- [ ] **Step 4: Run** `npx vitest run apps/web && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: manage groups on their own page`

---

### Task 5: The welcome dialog, and when it shows

**Files:**
- Create: `apps/web/src/Welcome.tsx`, `apps/web/src/WelcomeSteps.tsx`
- Modify: `apps/web/src/api.ts`, `Home.tsx`, `Assistants.tsx` (export `ConnectorUrl`), `en.ts`, `es.ts`, `styles.css`
- Test: `apps/web/src/welcome.test.tsx`

**Interfaces:**
- Consumes: `/api/welcome` (Task 1), the redirects (Task 2)
- Produces: `api.welcome(): Promise<{ seen: boolean }>`, `api.welcomeSeen(): Promise<{ seen: boolean }>`
- Produces, in `Welcome.tsx`:

```ts
export type Step = 'find' | 'add' | 'assistant';
export type Returned = { step: 'find' | 'add'; connected?: string; error?: RedirectError; group?: string };
export function welcomeSteps(a: {
  seen: boolean; search: SearchState; assistants: number; groups: number; invites: number;
  otherReturn: boolean; returned: Returned | null;
}): Step[] | null;   // null: don't show
export function Welcome(p: { steps: Step[]; returned: Returned | null; groups: GroupInfo[]; onClose: () => void }): ReactNode;
```

- Produces, in `WelcomeSteps.tsx`: `AssistantStep`, and placeholders for `FindStep` and `AddStep` that only show their title and Skip until Task 6

English copy, under a new `welcome` key:

- `title`: Welcome
- `close`: Close
- `skip`: Skip
- `continue`: Continue
- `done`: Done
- `steps`: Find your groups / Add a group / Use an assistant
- `assistantTitle`: Add expenses by just saying so
- `assistantText`: Connect ChatGPT or Claude once, then tell it what you paid.
- `assistantCan`: It can add expenses and check balances. It can’t edit or delete anything.
- `showMe`: Show me how

- [ ] **Step 1: Write the failing tests**
  - `welcomeSteps`, as a table of cases:
    - new person: `['find', 'add', 'assistant']`
    - `seen`, an invite, or `otherReturn`: `null`
    - search `on`, `off` or `unavailable`: no `find`
    - an assistant connected: no `assistant`
    - only `add` left: `null` with groups, `['add']` without
    - `returned` to `find` with the search `on`: `find` stays
    - `returned` when `seen`: `null`
  - `opens over Home once everything is known`; `stays closed when any of it fails to load`.
  - `skips every step`: three Skips close it, and PUT `/api/welcome` is sent once.
  - `closes with the button and with Escape`: both mark it seen. A click on the backdrop does neither.
  - `closes even when marking fails`
  - `opens the assistant guide in a new tab`: "Show me how" has `target="_blank"`, and the button beside it becomes Done.
  - `moves the focus to each step's title`
  - `tells the outcome on Home when it doesn't open`: returning with `seen: true` and an error shows Home's banner.
  - `forgets the return on reload`: `welcome`, `connected`, `error` and `group` leave the address.

- [ ] **Step 2: Run** `npx vitest run apps/web/src/welcome.test.tsx`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement.** Home loads the welcome state, search choice and connections beside what it loads already, and never waits for them to draw. The dialog follows `DeleteDialog.tsx`: native `<dialog>`, `showModal()`. Steps are listed on the left, and on top under 640px; a step can be opened from the list. Closing clears `welcomeAdded`. Going to a host isn't closing.

- [ ] **Step 4: Run** `npx vitest run apps/web && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: add a welcome screen shown once`

---

### Task 6: Find, start and connect groups in the dialog

**Files:**
- Modify: `apps/web/src/WelcomeSteps.tsx`, `Welcome.tsx`, `en.ts`, `es.ts`, `styles.css`
- Test: `apps/web/src/welcome.test.tsx`

**Interfaces:**
- Consumes: `useGroupSearch`, `SearchStatus`, `FoundList`, `ConnectGroup`, `CreateGroupForm`, `welcomeAdded` (Task 3); `Returned` (Task 5)
- Produces: `FindStep` and `AddStep`. The dialog calls `useGroupSearch` once and passes it to both, so the search survives changing steps.

English copy, under `welcome`:

- `findTitle`: Find the groups you’re already in
- `findText`: Groups can live on different hosts. We can look for yours and bring them here.
- `findNote`: existing `found.offerText`
- `asking`: We’re asking the other hosts. This can take up to 15 seconds.
- `keepGoing`: Keep going while we look
- `foundText`: Connect the ones you want here. Each opens its host to sign in, then brings you back.
- `noneText`: You can start one, or connect one with its handle, in the next step.
- `addTitle`: Add a group
- `addAgainTitle`: Add another group?
- `addText`: Start one for a trip or a home, or connect one you’re already in.
- `addAgainText`: Or continue, and add more later from Manage groups.
- `ready(name)`: {name} is ready
- `start`: Start a new group, with the hint: For a trip, a home or a regular dinner
- `connect`: Connect a group, with the hint: With its handle or a link to it
- `back`: Back
- `approve`: You’ll approve it on the group’s host, then come back here.

- [ ] **Step 1: Write the failing tests**
  - Find:
    - `asks no host before the press`: opening and skipping send no PUT to `/api/group-search` and no GET to `/api/found-groups`.
    - `turns into the search, then the result`: the title goes from `searching` to "We found 2 of your groups", in the live region; the step list shows the spinner, then the check mark.
    - `says when nothing was found`, `when some hosts did not answer`, and `when the search failed`, with Try again and Continue.
    - `keeps the offer when saving fails`
    - `keeps searching after moving on`: step 2 shows the search card, which becomes "We found 2 of your groups" and leads back to the list. `/api/found-groups` is called once.
    - `connects from the list`: posts `{ from: 'welcome-find' }`.
    - `marks every group connected here`: with two in `welcomeAdded` and in `/api/groups`, both rows say "Connected". One that isn't in `/api/groups` doesn't show.
  - Add:
    - `shows the form in the dialog`: "Start a new group" shows the name and handle fields, and the address doesn't change. Back returns to the two choices.
    - `starts a group and comes back`: posts `from: 'welcome-add'`; rendered again with `?welcome=add&connected=`, it says "Ski trip is ready" and offers Continue.
    - `retries a new group that was not approved`: posts `{ from: 'welcome-add', setup: true }` to connect, and nothing to `/api/groups`.
    - `tells a cancelled sign-in and a group you're not in`, on the step it started from.
    - `names no group this tab did not send`: without a matching `afterm.connecting`, the text names no group, and `welcomeAdded` gets nothing.
    - `keeps what is typed when the search ends`: the name field keeps its value and focus.
    - `works again after going back`: a `pageshow` with `persisted` frees the buttons.
  - `goes through all of it`: find, connect, start, assistant, Done; it ends on Home, marked seen.

- [ ] **Step 2: Run** `npx vitest run apps/web/src/welcome.test.tsx`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** On return, add `connected` to `welcomeAdded` only if it equals `connecting.get()`, then clear `connecting`. The found title counts the groups still to connect plus those connected in this step. Match the mockup's layout.

- [ ] **Step 4: Run** `npx vitest run apps/web && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: find, start and connect groups in the welcome screen`

---

### Task 7: Privacy page, docs and a full check

**Files:**
- Modify: `apps/web/src/i18n/en.ts`, `es.ts`, `docs/e2e.md`, `docs/superpowers/specs/2026-12-19-find-my-groups-design.md`, `docs/superpowers/specs/2026-12-20-welcome-and-manage-groups-design.md`
- Test: `apps/web/src/pages.test.tsx`

English copy:

- "Finding your groups on other hosts", first item: This is off until you turn it on, in the welcome screen, on Manage groups or in Settings.
- "In Afterm.at's database", new item: That you have seen the welcome screen, and when.

- [ ] **Step 1: Write the failing test** `the privacy page covers the welcome screen`: both lines show, in English and Spanish.

- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages.test.tsx`. Expected: the new test FAILS.

- [ ] **Step 3: Implement** the copy. In `docs/e2e.md`, add a scenario: welcome screen, find, connect, cancel, start, finish. In the older design, point "What people see" to the new one. In the new design, say the browser also keeps which groups this tab connected from the welcome screen, and that the local database gets the new table instead of a reset.

- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Look at it** in the browser with mocked answers, at 1280 and 390 px, in English and Spanish: each step, each ending of the search, both forms, a cancelled sign-in, Manage groups and Home. Once more with animations off.

- [ ] **Step 6: Commit** `docs: cover the welcome screen in privacy and the e2e check`

- [ ] **Step 7: Check with the owner's account** on the local server. Needs the owner: it signs in at real hosts, and starting a group makes a real one on group.nbaglivo.dev.

- [ ] **Step 8: With the owner's go-ahead,** push, and update PR #14's description. Shipping then follows Task 9 of `2026-12-19-find-my-groups.md`, except that its checks for the offer on Home now apply to the welcome screen and Manage groups. Set `privacy.updated` to the day it ships.
