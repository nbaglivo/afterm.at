# Find My Groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After a one-time yes, Home shows the groups a person is in on every group host gin knows, each with a Connect button.

**Architecture:** gin gets a public `listHosts` method. Afterm's server fetches that list, asks each host `getActorGroups` through the person's PDS, checks that each group really lives on the host that reported it, and keeps the result in memory for an hour. The person's choice is one row in `afterm.db`. Home and Settings read two small routes.

**Tech Stack:** Node 24 running TypeScript directly, Hono, `node:sqlite`, React, Vitest, OpenTelemetry.

**Spec:** `docs/superpowers/specs/2026-12-19-find-my-groups-design.md`

## Global Constraints

- Two repos: Task 2 is in `/Users/nico/devel/gin`; everything else is in `/Users/nico/devel/afterm.at`.
- No host other than Afterm's own is asked before the person said yes.
- Found groups never go in the database, logs, metrics or traces.
- Limits: 5 s per host, 6 hosts at a time, 15 s in total, at most 500 groups per host.
- Cache: in memory, per person, 1 hour; 5 minutes when incomplete.
- Names are cut to 64 graphemes.
- 404 and 501 from a host mean "unsupported" and don't make a result incomplete.
- `DIRECTORY_URL` is optional; without it there is no offer, switch or search.
- No confirmations written, no `listSpaces`.
- New text goes in both `en.ts` and `es.ts`. Spanish uses voseo, as the rest of `es.ts` does.
- Commits: conventional, lowercase. Never push or deploy without the owner's go-ahead.

## Review Focus

- A host reports a group that lives elsewhere, or two hosts report the same one: shown once, from its real host only (Task 5).
- A host pages forever, or answers with junk instead of groups: the search stops at its limits and other hosts' groups still show (Task 5).
- The person turns the search off in one tab while another is searching: the running search shows and stores nothing (Tasks 5 and 6).
- A found group has no name or no valid handle: it still shows, by handle or DID, and can be connected (Task 5).
- Saving the choice fails: the offer stays with an error, and nothing claims to be on (Task 7).

---

### Task 1: Prove a signed-in call works on another host

No product code. This decides whether the rest goes ahead.

**Files:**
- Create: a throwaway script in the session scratchpad, not in the repo

- [ ] **Step 1: Make a fresh local session.** Run `npm run dev:server` and `npm run dev:web`, and have the owner sign in at `http://127.0.0.1:5173`. Then stop the dev server. Don't use the production sessions: refreshing one from a second process can end it.

- [ ] **Step 2: Call other hosts.** The script builds `Auth.create` the way `src/index.ts` does, on the local data folder, restores the owner's `personalAgent`, and for `did:web:groups.grain.social`, `did:web:grp.zeens.social` and `did:web:group.nbaglivo.dev` calls `xrpc(agent, 'org.atgrp.internal.getActorGroups', { params: { actor: user, limit: '100' }, proxy: '<did>#atgrp' })`. It prints the status, the error name and the number of groups, never names.

Expected: 200 with a `groups` array from all three.

- [ ] **Step 3: Decide.** If the other hosts refuse with an auth error, stop and take it back to the owner. An empty list still counts as success. Delete the script.

---

### Task 2: gin lists its hosts

Repo: `/Users/nico/devel/gin`.

**Files:**
- Create: `lexicons/dev/nbaglivo/directory/listHosts.json`
- Modify: `src/store/store.ts`, `src/api/app.ts`, `src/api/landing.ts`, `README.md`
- Test: `src/store/store.test.ts`, `src/api/app.test.ts`

**Interfaces:**
- Produces: `Store.listHosts(limit: number, cursor: string | undefined, block: Blocklist): { hosts: { host: string; groups: number }[]; cursor?: string }`
- Produces: `GET /xrpc/dev.nbaglivo.directory.listHosts?limit&cursor` returning the same shape. `host` is an origin, such as `https://groups.grain.social`.

- [ ] **Step 1: Write the failing tests**

```ts
// store.test.ts, using the file's `visible` and `none` helpers
describe('listHosts', () => {
  it('counts visible groups per host, most first, then by host', () => {
    const s = Store.open(':memory:');
    visible(s, 'did:plc:a', 100, { hostUrl: 'https://b.example' });
    visible(s, 'did:plc:b', 100, { hostUrl: 'https://a.example' });
    visible(s, 'did:plc:c', 100, { hostUrl: 'https://big.example' });
    visible(s, 'did:plc:d', 100, { hostUrl: 'https://big.example' });
    s.markDeclared('did:plc:pending', 100);
    expect(s.listHosts(10, undefined, none)).toEqual({
      hosts: [
        { host: 'https://big.example', groups: 2 },
        { host: 'https://a.example', groups: 1 },
        { host: 'https://b.example', groups: 1 }
      ]
    });
  });
  it('leaves out blocked hosts and hosts with only blocked groups', () => {
    const s = Store.open(':memory:');
    visible(s, 'did:plc:a', 100, { hostUrl: 'https://evil.example' });
    visible(s, 'did:plc:b', 100, { hostUrl: 'https://other.example' });
    const block = { dids: new Set(['did:plc:b']), hosts: new Set(['https://evil.example']) };
    expect(s.listHosts(10, undefined, block)).toEqual({ hosts: [] });
  });
  it('pages', () => {
    const s = Store.open(':memory:');
    visible(s, 'did:plc:a', 100, { hostUrl: 'https://a.example' });
    visible(s, 'did:plc:b', 100, { hostUrl: 'https://b.example' });
    const first = s.listHosts(1, undefined, none);
    expect(first.hosts.map((h) => h.host)).toEqual(['https://a.example']);
    expect(s.listHosts(1, first.cursor, none)).toEqual({ hosts: [{ host: 'https://b.example', groups: 1 }] });
  });
});

// app.test.ts
it('lists hosts', async () => {
  const res = await make().request(`${NS}.listHosts`);
  expect(res.headers.get('cache-control')).toBe('max-age=60');
  expect(await json(res)).toEqual({
    hosts: [{ host: 'https://host.example', groups: 1 }, { host: 'https://other.example', groups: 1 }]
  });
});
it('refuses a bad limit for hosts', async () => {
  expect((await make().request(`${NS}.listHosts?limit=0`)).status).toBe(400);
});
```

Also add `'listHosts'` to the methods the landing page test expects.

- [ ] **Step 2: Run** `npx vitest run src/store/store.test.ts src/api/app.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** `listHosts` groups by `g.host_url` over `VISIBLE`, ordered by `groups DESC, host ASC`, with the existing offset cursor. The route uses the existing `limit` and `cursor` schemas. Add the method to `METHODS` and to the landing page. The lexicon follows `listGroupsByHost.json`, with an inline `#hostView` (`host` uri and `groups` integer, both required). In the README, add under the API section:

```
List the hosts that have visible groups:

    curl 'http://localhost:3000/xrpc/dev.nbaglivo.directory.listHosts'
```

- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: list the hosts that have visible groups`

---

### Task 3: Save the person's choice

**Files:**
- Create: `apps/server/src/storage/group-search.ts`
- Modify: `apps/server/src/storage/ledger-db.ts` (schema version 4)
- Test: `apps/server/src/storage/group-search.test.ts`; update the version expectation from 3 to 4 in `oauth/store.test.ts` and `storage/confirmations.test.ts`

**Interfaces:**
- Produces: `type SearchChoice = 'ask' | 'on' | 'off'`
- Produces: `class SqliteGroupSearch { constructor(db: DatabaseSync, now?: () => string); get(user: string): SearchChoice; set(user: string, on: boolean): void }`

- [ ] **Step 1: Write the failing tests**

```ts
const alice = 'did:plc:alice';
it('is ask until the person answers', () => {
  expect(new SqliteGroupSearch(openDatabase(':memory:')).get(alice)).toBe('ask');
});
it('keeps the last answer, per person', () => {
  const s = new SqliteGroupSearch(openDatabase(':memory:'));
  s.set(alice, true);
  expect(s.get(alice)).toBe('on');
  s.set(alice, false);
  expect(s.get(alice)).toBe('off');
  expect(s.get('did:plc:bob')).toBe('ask');
});
```

- [ ] **Step 2: Run** `npx vitest run apps/server/src/storage/group-search.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement.** Version 4 follows the version 3 block's transaction pattern and creates:

```sql
CREATE TABLE group_search (
  user_did TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
```

- [ ] **Step 4: Run** `npx vitest run apps/server && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: store whether a person wants their groups found`

---

### Task 4: Get the host list from gin

**Files:**
- Create: `apps/server/src/groups/directory.ts`
- Modify: `apps/server/src/config.ts`, `deploy/.env.example`, `deploy/README.md`
- Test: `apps/server/src/groups/directory.test.ts`

**Interfaces:**
- Consumes: gin's `listHosts` (Task 2)
- Produces: `class HostDirectory { constructor(deps: { url: string; fetch: typeof fetch; now?: () => number }); hosts(): Promise<string[] | null> }`. Returns host origins, or `null` when there has never been a list. Never rejects.
- Produces: `Config.directoryUrl?: string`, from `DIRECTORY_URL`

- [ ] **Step 1: Write the failing tests.** Each uses a fake `fetch` and a settable `now`:
  - `follows the cursor`: two pages give `['https://a.test', 'https://b.test']`, and the first URL is `https://gin.test/xrpc/dev.nbaglivo.directory.listHosts?limit=100`.
  - `keeps the list for an hour`: a second call at 59 minutes makes no fetch; at 61 minutes it does.
  - `shares one fetch between calls at the same time`: two calls together make one fetch.
  - `uses the last list when gin fails`: after the hour, a 500 still returns the old list and logs one `group-search.directory` warning.
  - `answers null when there has never been a list`: a rejected fetch gives `null`, and the next call tries again.
  - `drops entries that are not https origins`: `http://a.test`, `nonsense` and `42` are dropped, and `https://A.test/path` becomes `https://a.test`.
  - `stops after 20 pages`: a cursor that never ends makes exactly 20 fetches.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/groups/directory.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement.** A failed page fails the whole refresh, so a partial list never replaces a full one. Add to `deploy/.env.example`, as a comment line and a setting: `# Optional: a gin directory, to find people's groups on other hosts` and `DIRECTORY_URL=`. An empty value counts as unset. Describe it in `deploy/README.md`, including that clearing it turns the feature off.

- [ ] **Step 4: Run** the same test, then `npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: read the list of group hosts from gin`

---

### Task 5: Search the hosts

**Files:**
- Create: `apps/server/src/groups/search.ts`
- Modify: `apps/server/src/storage/host.ts`, `apps/server/src/telemetry/metrics.ts`, `apps/server/package.json` (add `@opentelemetry/core`, the version already in the lockfile)
- Test: `apps/server/src/groups/search.test.ts`, `apps/server/src/storage/host.test.ts`

**Interfaces:**
- Consumes: `HostDirectory.hosts()` (Task 4), `Identity` from `groups/finder.ts`
- Produces, in `storage/host.ts`: `actorGroups(n: Names, p: PersonalSession, hostDid: string, opts?: { signal?: AbortSignal; max?: number }): Promise<GroupInfo[]>`. `HostStorage.myGroups` now calls it with no `max`, and behaves as before.
- Produces, in `groups/search.ts`:

```ts
export type FoundGroup = { did: string; handle?: string; displayName?: string; host: string }; // host: bare hostname
export type Found = { groups: FoundGroup[]; incomplete: boolean };
export class GroupSearch {
  constructor(deps: {
    directory: Pick<HostDirectory, 'hosts'>;
    list: (p: PersonalSession, hostDid: string, opts: { signal: AbortSignal; max: number }) => Promise<GroupInfo[]>;
    resolve: (did: string) => Promise<Identity>;
    fetch: typeof fetch;   // the guarded outbound fetch, for describeServer
    ownHost: string;       // groupHostUrl, skipped
  });
  find(p: PersonalSession): Promise<Found>; // never rejects
  forget(user: string): void;
}
```

- Produces, in `telemetry/metrics.ts`: counter `afterm.group_search.requests` and histogram `afterm.group_search.duration` (ms), both with attributes `host` (hostname) and `outcome` (`ok`, `unsupported`, `timeout`, `error`)

- [ ] **Step 1: Write the failing tests** for `search.test.ts`, with fake timers and fake deps:
  - `finds groups on every host but our own`: the own host is never described or listed; results are sorted by name, then DID.
  - `drops a group that lives on another host`: host B claims a group whose PDS is host A. With only B listing it, the result is empty. With both listing it, it shows once with host A.
  - `shows a group without a name or a valid handle`: gives `{ did, host }`. The handle always comes from `resolve`, never from the host's answer.
  - `cuts long names`: 80 emoji become 64 graphemes, and a blank name is left out.
  - `skips a host that does not serve the method`: 501 and 404 give `incomplete: false`.
  - `keeps the rest when a host hangs`: one host never answers; after 5 s the result has the other host's groups and `incomplete: true`, and its signal is aborted.
  - `keeps groups already checked when a host runs out of time`: one resolution succeeds and one hangs; after 5 s the first is kept and `incomplete` is true.
  - `asks 6 hosts at a time and stops at 15 s`: with 30 hanging hosts, at most 6 are in flight, and `find` settles at 15 s.
  - `survives junk`: a `groups` value that isn't a list, entries without a DID, and a `describeServer` without a DID never reject, and other hosts' groups still show.
  - `is incomplete without a host list`: `hosts()` gives `null`, so the result is `{ groups: [], incomplete: true }`.
  - `remembers for an hour, or 5 minutes when incomplete`, and `shares one search between two calls`.
  - `does not remember a search that was forgotten while running`: `find`, then `forget`, then let it finish; the next `find` asks again.
  - `puts nothing personal in telemetry`: with `setupTestTelemetry` and `captureLogs`, spans, metrics and logs contain no user DID, group DID or group name.

  For `host.test.ts`:
  - `stops at max groups`: endless pages with `max: 500` return 500 groups after 5 requests.
  - `proxies to the given host`: the header is `did:web:other.test#atgrp`.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/groups/search.test.ts apps/server/src/storage/host.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** What the tests don't settle:
  - The 5 s covers a host's whole turn: `describeServer`, listing and checking. Race each step against the abort signal, since `resolve` takes none.
  - Within a host, check 6 groups at a time. A group whose DID doesn't resolve is dropped and makes the result incomplete.
  - A match is kept when `new URL(identity.pds).origin` equals the host's origin.
  - Service DIDs are cached per origin for the life of the process, on success only.
  - The cache holds one entry per person, with the running promise. When a search ends it sets its expiry only if the map still holds that same entry. Expiry is an unref'd timer that deletes the entry, so nothing outlives its time.
  - Run the search inside `context.with(suppressTracing(context.active()), ...)`. Without it, resolving a group puts its DID in a span's `url.full`.
  - Per-host failures are only counted, never logged.

- [ ] **Step 4: Run** the same tests, then `npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: find a person's groups on other hosts`

---

### Task 6: Routes and wiring

**Files:**
- Modify: `apps/server/src/routes/app.ts`, `apps/server/src/index.ts`
- Test: `apps/server/src/routes/app.test.ts`

**Interfaces:**
- Consumes: `SqliteGroupSearch` (Task 3), `GroupSearch` (Task 5), `Config.directoryUrl` (Task 4)
- Produces: an optional `createApp` dep, `groupSearch?: { choice: Pick<SqliteGroupSearch, 'get' | 'set'>; search: Pick<GroupSearch, 'find' | 'forget'> }`
- Produces, for signed-in people (401 otherwise):
  - `GET /api/group-search` returns `{ search: 'unavailable' | 'ask' | 'on' | 'off' }` and never searches. The spec's two routes would make Settings run a search just to draw its switch, so this one is added.
  - `PUT /api/group-search` with `{ on: boolean }` returns `{ search }`. A non-boolean gives 400 `InvalidRequest`; without the dep, 404 `NotFound`.
  - `GET /api/found-groups` returns `{ search, groups: FoundGroup[], incomplete: boolean }`.

- [ ] **Step 1: Write the failing tests**
  - `is unavailable without a directory`: both GETs say `unavailable`, and the PUT gives 404.
  - `never searches before a yes`: with `ask` and `off`, `/api/found-groups` gives empty `groups`, and `find` was not called.
  - `searches after a yes`: PUT `{ on: true }`, then the GET returns the found groups with `search: 'on'`.
  - `leaves out groups that are already connected`: a found DID in `auth.groupsOf(user)` is missing, though `find` still returns it.
  - `shows nothing when turned off mid-search`: hold `find` open, PUT `{ on: false }`, release it; the GET answers `{ search: 'off', groups: [], incomplete: false }`.
  - `forgets on opt-out, sign-out and leaving`: `forget` is called with the user for each.
  - `refuses a choice that is not true or false`: `{ on: 'yes' }` gives 400.
  - `needs a signed-in user`: all three give 401.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/routes/app.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** `/api/found-groups` reads the choice again after `find` returns. `index.ts` builds the dep only when `config.directoryUrl` is set, with `outbound.fetch` for both `HostDirectory` and `GroupSearch`, and `auth.resolveIdentity` as `resolve`.

- [ ] **Step 4: Run** `npx vitest run apps/server && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: serve found groups and the choice to search`

---

### Task 7: The offer and results on Home

**Files:**
- Create: `apps/web/src/FoundGroups.tsx`
- Modify: `apps/web/src/api.ts`, `apps/web/src/Home.tsx`, `apps/web/src/GroupTiles.tsx`, `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/es.ts`, `apps/web/src/styles.css`
- Test: `apps/web/src/found-groups.test.tsx`

**Interfaces:**
- Consumes: the routes from Task 6
- Produces: `api.foundGroups()`, `api.groupSearch()`, `api.setGroupSearch(on: boolean)`; type `SearchState = 'unavailable' | 'ask' | 'on' | 'off'`
- Produces, in `GroupTiles.tsx`: `useConnect(): { busy: string | null; error: unknown; connect: (group: string) => void }`. It takes over `ConnectGroup`'s `connect` function, and both components use it.
- Produces: `<FoundGroups />`, rendered in `Home.tsx` between the group cards and `<GroupTiles>`

English copy, under a new `found` key:

- `offerTitle`: Find your groups on other hosts
- `offerText`: We’ll ask every group host we know of, including ones added later, which groups you’re in. Each host will see your account’s address (DID), even if you have no groups there. You can turn this off in Settings.
- `find`: Find my groups
- `notNow`: Not now
- `title`: Found on other hosts
- `searching`: Looking for your groups…
- `none`: No other groups found.
- `incomplete`: Some hosts didn’t answer. You can still connect a group with its handle.

- [ ] **Step 1: Write the failing tests**, rendering `<FoundGroups />` with `mockApi`:
  - `offers the search until it is answered`: `ask` shows the title, the text and both buttons.
  - `finds groups after a yes`: the button sends PUT `{ on: true }`, then the list shows "Film club" and "on groups.grain.social".
  - `hides the offer on not now`: sends PUT `{ on: false }`, and the section is gone.
  - `keeps the offer when saving fails`: a 500 shows the error and leaves both buttons usable.
  - `says when nothing was found, only right after a yes`: shows `none` after the click; with `on` and no groups on load, nothing renders.
  - `says when some hosts did not answer`: shows `incomplete`, with and without groups.
  - `connects a found group`: sends POST `/api/groups/<did>/connect` with `{ from: 'home' }`, sets `afterm.connecting`, and goes to the returned URL.
  - `names each connect button for its group`: the accessible name is "Connect Film club".
  - `stays out of the way`: `unavailable`, `off` and a failed first load render nothing.
  - On `<Home>`: `shows groups while the search is still running`: with `/api/found-groups` pending, the group cards are there.

- [ ] **Step 2: Run** `npx vitest run apps/web/src/found-groups.test.tsx`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement.** Rows reuse `.group-preview` and the skeleton reuses `.group-preview-skeleton`, inside an `aria-live="polite"` region. Show the skeleton only once the search is known to be on: after a yes, or on load when `api.groupSearch()` says `on`. Only then call `api.foundGroups()`.

- [ ] **Step 4: Run** `npx vitest run apps/web && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Look at it** in the browser with mocked answers, at phone and desktop widths: the offer, the results, the skeleton and the incomplete note.

- [ ] **Step 6: Commit** `feat: show groups found on other hosts on home`

---

### Task 8: Settings switch and privacy page

**Files:**
- Modify: `apps/web/src/Settings.tsx`, `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/es.ts`
- Test: `apps/web/src/settings.test.tsx`, `apps/web/src/pages.test.tsx`

**Interfaces:**
- Consumes: `api.groupSearch()` and `api.setGroupSearch()` (Task 7)

English copy:

- `settings.findTitle`: Find my groups on other hosts
- `settings.findHint`: Asks every group host we know of which groups you’re in. Each host sees your account’s address (DID).
- Privacy, new section "Finding your groups on other hosts", after "Assistants":
  - This is off until you turn it on, on the home page or in Settings.
  - When it’s on, Afterm.at asks every group host listed in our public group directory (directory.nbaglivo.dev) which groups you’re in. Hosts are run by other people, and new ones can join the list. Each one sees your account’s address (DID), even if you have no groups there.
  - We store whether you turned it on. The groups we find are held in memory for up to an hour and never written down. Turning it off clears them at once.
- Privacy, "Who else handles your data", new item: lead "Other group hosts", text ", but only if you turn on finding your groups, or connect a group that lives on one."
- Privacy, "In Afterm.at's database", new item: Whether you asked us to find your groups on other hosts.
- `privacy.updated`: the date this ships

- [ ] **Step 1: Write the failing tests**
  - `turns the search on and off`: the switch named "Find my groups on other hosts" starts from `GET /api/group-search`, sends the PUT, and flips `aria-checked` once the answer arrives.
  - `treats not answered as off`: with `ask`, `aria-checked` is `false`.
  - `goes back when saving fails`: a 500 shows the error, and the switch keeps its old value.
  - `has no switch without a directory`: with `unavailable` or a failed load, there is no such switch.
  - `the privacy page explains the search`, in `pages.test.tsx`: the section heading is there in English and Spanish.

- [ ] **Step 2: Run** `npx vitest run apps/web/src/settings.test.tsx apps/web/src/pages.test.tsx`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** with the existing `Row` and the `.switch` classes, with a plain knob and no pizza. Disable the switch while it saves.

- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: switch for finding groups in settings, and say so in privacy`

---

### Task 9: Ship it

Each step needs the owner's go-ahead.

- [ ] **Step 1: gin.** Push gin's `main`, wait for its image build to pass, then run `./deploy.sh gin` in `~/devel/infra`. Check that `https://directory.nbaglivo.dev/xrpc/dev.nbaglivo.directory.listHosts` lists the hosts and that the sum of `groups` matches `getStats`.
- [ ] **Step 2: Afterm, still off.** Push, wait for the images, and update `/opt/afterm` as `deploy/README.md` says. Check that Home shows no offer.
- [ ] **Step 3: Turn it on.** Back up `/opt/afterm/.env`, add `DIRECTORY_URL=https://directory.nbaglivo.dev`, and run `docker compose up -d server`.
- [ ] **Step 4: Check with the owner's account.** The offer shows, the yes finds the expected groups, one connects, and the Settings switch clears the results. `afterm_group_search_requests` shows up in Prometheus by host and outcome, and a Loki search for the owner's DID around that time finds nothing from the search.
- [ ] **Step 5: If it goes wrong,** clear `DIRECTORY_URL` and run `docker compose up -d server` again.
