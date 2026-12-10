# Bluesky Avatars Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show each person's real Bluesky profile picture wherever the app shows an avatar, falling back to today's coloured initials.

**Architecture:** A server-side avatar lookup calls Bluesky's public AppView `app.bsky.actor.getProfiles` (batched by 25, 1.5 s budget, 10 min in-memory cache) and the group view and `/api/me` responses carry the URLs. The web `Avatar` renders an `<img>` when given a `src` and falls back to initials on error.

**Tech Stack:** Node + Hono server, React + Vite web, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-10-bluesky-avatars-design.md`

## Global Constraints

- AppView endpoint: `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles`, `actors` query param repeated, at most 25 per request.
- Whole lookup budget: 1500 ms. On timeout or error: no avatars for the missing DIDs, one `console.warn`, never a failed response.
- Cache per DID for 600000 ms (10 min), including "no avatar".
- `people` keeps its shape; avatars travel in a separate `avatars: Record<did, string>` (only DIDs that have one). `/api/me` gains `avatar?: string`.
- Display names are out of scope; handles stay the names shown.
- No new dependencies.

## Review Focus

- AppView returns only some of the requested DIDs (deleted or suspended accounts): the others get no avatar and are cached as such, the rest still show.
- AppView answers non-2xx or malformed JSON: treated like a failure, initials shown, nothing thrown.
- A group with more than 25 people: every chunk is requested, not just the first.
- An avatar URL that 404s in the browser: the circle shows initials, never a broken-image icon.
- A failed lookup is not cached, so the next view tries again.

---

### Task 1: Server avatar lookup

**Files:**
- Create: `apps/server/src/profiles.ts`
- Test: `apps/server/src/profiles.test.ts`

**Interfaces:**
- Produces:
  - `export type AvatarLookup = (dids: string[]) => Promise<Record<string, string>>`
  - `export function createAvatarLookup(opts?: { fetch?: typeof fetch; timeoutMs?: number; ttlMs?: number; now?: () => number }): AvatarLookup` — defaults `globalThis.fetch`, `1500`, `600000`, `Date.now`.

- [ ] **Step 1: Write the failing tests** in `profiles.test.ts`, with a fake `fetch` that records URLs and answers `{ profiles: [...] }`:
  - `returns avatars for profiles that have one`: dids `[a, b]`, response `[{ did: a, avatar: 'https://cdn.test/a.jpg' }, { did: b }]` → `{ [a]: 'https://cdn.test/a.jpg' }`; the URL is `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles?actors=<a>&actors=<b>` (URL-encoded).
  - `splits into requests of 25`: 30 distinct dids → 2 fetch calls, with 25 and 5 `actors` params.
  - `caches hits and misses for ttl`: two calls with the same `[a, b]` → 1 fetch; after advancing `now` by 600001 → 2 fetches.
  - `only fetches dids not in cache`: call `[a]`, then `[a, c]` → second request has only `actors=<c>`.
  - `returns what it has on failure and does not cache it`: fetch rejects → `{}`, `console.warn` called once (spy); next call fetches again.
  - `non-ok or malformed response counts as failure`: status 500, then body `{ nope: 1 }` → `{}` both times.
  - `gives up after timeoutMs`: fetch never resolves (respects `signal`), `timeoutMs: 20` → resolves `{}`.
  - `empty list makes no request`: `[]` → `{}`, 0 fetch calls.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/profiles.test.ts` — expected FAIL, module not found.

- [ ] **Step 3: Implement `createAvatarLookup`** in `profiles.ts`. Dedupe input; cache is a `Map<did, { avatar?: string; at: number }>`; one `AbortSignal.timeout(timeoutMs)` shared by all chunk fetches run with `Promise.all`; a chunk that fails leaves its DIDs uncached; one `console.warn('avatar lookup: <message>')` per call that had any failure. Only `typeof avatar === 'string' && avatar` counts.

- [ ] **Step 4: Run** the same command — expected PASS.

- [ ] **Step 5: Commit** `feat: look up bluesky avatars with a short cache`.

### Task 2: Avatars in the API responses

**Files:**
- Modify: `apps/server/src/routes/app.ts` (`Deps`, `createApp`, `GET /api/me` ~line 203, `GET /api/groups/:group` ~line 339)
- Modify: `apps/server/src/index.ts`
- Test: `apps/server/src/routes/app.test.ts`

**Interfaces:**
- Consumes: `AvatarLookup`, `createAvatarLookup` from Task 1.
- Produces: group view JSON gains `avatars: Record<string, string>`; `/api/me` JSON gains `avatar?: string`.

- [ ] **Step 1: Write the failing tests** in `app.test.ts`. In `beforeEach`, pass `avatars: async (dids) => Object.fromEntries(dids.filter((d) => d === alice).map((d) => [d, 'https://cdn.test/alice.jpg']))`.
  - `serves avatars for the group's people`: `view.avatars` equals `{ [alice]: 'https://cdn.test/alice.jpg' }`.
  - `includes the signed-in user's avatar`: `GET /api/me` as alice has `avatar: 'https://cdn.test/alice.jpg'`; as bob has no `avatar` key.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/routes/app.test.ts` — expected FAIL on the two new tests.

- [ ] **Step 3: Implement.** Add `avatars?: AvatarLookup` to `Deps`, defaulting to `async () => ({})`. In the group route, run `avatars([...dids])` in parallel with the handle lookups and add `avatars` to the JSON. In `/api/me`, add `avatars([did])` to the existing `Promise.all` and set `avatar` only when present. In `index.ts`, pass `avatars: createAvatarLookup()`.

- [ ] **Step 4: Run** `npx vitest run apps/server && npm run typecheck -w @aftermath/server` — expected PASS, no type errors.

- [ ] **Step 5: Commit** `feat: send avatar urls with the group view and me`.

### Task 3: Avatars in the web app

**Files:**
- Modify: `apps/web/src/api.ts` (`GroupView`, `Me`)
- Modify: `apps/web/src/bits.tsx` (`Avatar`)
- Modify: `apps/web/src/styles.css` (`.avatar`)
- Modify: `apps/web/src/GroupPage.tsx`, `SettleUp.tsx`, `Ledger.tsx`, `ExpenseForm.tsx`, `AddExpense.tsx`, `ItemPage.tsx`, `Shell.tsx`
- Test: `apps/web/src/bits.test.tsx`, `apps/web/src/group.test.tsx`

**Interfaces:**
- Consumes: group view `avatars`, `/api/me` `avatar` from Task 2.
- Produces: `Avatar` props gain `src?: string`; `Ledger` and `ExpenseForm` props gain `avatars?: Record<string, string>`.

- [ ] **Step 1: Write the failing tests.**
  - `bits.test.tsx` `describe('avatar')`:
    - `shows the picture when given a src`: `render(<Avatar did="did:plc:a" people={{ 'did:plc:a': 'alice.test' }} index={0} src="https://cdn.test/a.jpg" />)` → an `img` with that `src` and `alt=""` inside `.avatar`; no initials text.
    - `falls back to initials when the image fails`: same render, `fireEvent.error(img)` → no `img`, text is the initials for `alice.test`.
    - `shows initials without a src`: no `img`.
  - `group.test.tsx`: with the group mock returning `avatars: { [alice]: 'https://cdn.test/alice.jpg' }`, the group page has an `img` with that `src` in the member stack.

- [ ] **Step 2: Run** `npx vitest run apps/web/src/bits.test.tsx apps/web/src/group.test.tsx` — expected FAIL.

- [ ] **Step 3: Implement.**
  - `api.ts`: `GroupView.avatars: Record<string, string>`; `Me.avatar?: string`.
  - `Avatar`: keep a `failed` state reset when `src` changes; render `<img src={src} alt="" />` while `src && !failed`, initials otherwise. `title` and sizing unchanged.
  - CSS: `.avatar { overflow: hidden; }` and `.avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }`.
  - Call sites pass `src={view.avatars?.[did]}` (or `avatars?.[d]` in `Ledger` and `ExpenseForm`, which receive `avatars={view.avatars}` from `GroupPage`, `AddExpense` and `ItemPage`).
  - `Shell.tsx`: replace the hand-made chip with `<Avatar did={me.did} people={people} index={0} size={36} src={me.avatar} />`.

- [ ] **Step 4: Run** `npm test && npm run typecheck` — expected all PASS.

- [ ] **Step 5: Look at it.** Run `npm run dev:server` and `npm run dev:web`, sign in, open a group: real pictures in the member stack, ledger, settle-up, expense form and sidebar; an account without a picture shows initials.

- [ ] **Step 6: Commit** `feat: show real bluesky avatars across the app`.
