# Handle Autocomplete Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** As someone types in the sign-in handle field, suggest matching AT Protocol accounts from Bluesky's public typeahead; picking one fills the field.

**Architecture:** A small fetch module (`handles.ts`) wraps `app.bsky.actor.searchActorsTypeahead` and turns every failure into "no suggestions". A `HandleInput` combobox component owns debouncing, stale-answer dropping and keyboard handling, and replaces the plain input in `SignIn`. It reuses the `.dd-menu` / `.dd-opt` listbox styles from the Settings language dropdown.

**Tech Stack:** React 19, TypeScript, Vitest + Testing Library (jsdom), plain CSS in `styles.css`.

**Spec:** `docs/superpowers/specs/2026-12-10-handle-autocomplete-design.md`

## Global Constraints

- Endpoint: `https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead?q=<query>&limit=6`, called from the browser, no credentials.
- Search from 2 characters (after stripping a leading `@` and trimming), 250 ms after the last keystroke.
- Up to 6 suggestions.
- Any failure (network, non-2xx, bad JSON, abort): no dropdown, no message, sign-in unaffected.
- Only the latest query's answer may show; earlier answers are dropped.
- Picking fills the field and closes the list; it never submits.
- No new dependencies. No privacy notice. Nothing stored.
- Field attributes: `autoComplete="username"`, `autoCapitalize="none"`, `spellCheck={false}`.

## Review Focus

- Typing `@alice`: the query sent is `alice`; the field still shows what was typed.
- Typing fast `al` → `alic`: the answer for `al` arriving after the one for `alic` must not replace it (abort the older request and check the query on arrival).
- Enter while the list is open but nothing is highlighted: the form submits as today, with the typed text.
- Clearing the field, or going below 2 characters: the list closes and no request is sent.
- An actor without an avatar or display name: the row shows an initial circle and the handle alone, no broken image.

---

### Task 1: The suggestion fetcher

**Files:**
- Create: `apps/web/src/handles.ts`
- Test: `apps/web/src/handles.test.ts`

**Interfaces:**
- Produces:
  - `type HandleSuggestion = { did: string; handle: string; displayName?: string; avatar?: string }`
  - `handleQuery(typed: string): string | null`: trims, strips one leading `@`, returns `null` below 2 characters.
  - `suggestHandles(query: string, signal?: AbortSignal): Promise<HandleSuggestion[]>`: never rejects; returns `[]` on any failure.
  - `const SUGGEST_LIMIT = 6`

- [ ] **Step 1: Write the failing tests** in `handles.test.ts`, stubbing `fetch` with `vi.stubGlobal`:
  - `handleQuery('  @alice ')` → `'alice'`; `handleQuery('a')` → `null`; `handleQuery('@a')` → `null`; `handleQuery('al')` → `'al'`.
  - `suggestHandles('alic')` calls fetch once with exactly `https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead?q=alic&limit=6` and maps `{ actors: [{ did, handle, displayName, avatar, extra… }] }` to `[{ did, handle, displayName, avatar }]` (extra fields dropped).
  - The query is URL-encoded: `suggestHandles('a b')` → `q=a%20b`.
  - Resolves `[]` when fetch rejects, when the response is 500, when the JSON has no `actors` array, and when the signal aborts.

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run apps/web/src/handles.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `handles.ts`.** Use `encodeURIComponent` and pass the `signal` to `fetch`. Wrap the whole thing in try/catch → `[]`. Keep only entries with a string `did` and `handle`.

- [ ] **Step 4: Run them and see them pass**

Run: `npx vitest run apps/web/src/handles.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/handles.ts apps/web/src/handles.test.ts
git commit -m "feat: fetch handle suggestions from bluesky's public typeahead"
```

### Task 2: The combobox on the sign-in field

**Files:**
- Create: `apps/web/src/HandleInput.tsx`
- Modify: `apps/web/src/Login.tsx` (`SignIn`'s `<input>`)
- Modify: `apps/web/src/styles.css` (positioning of the menu under the input, row avatar)
- Test: `apps/web/src/pages.test.tsx` (`describe('login')`)

**Interfaces:**
- Consumes: `handleQuery`, `suggestHandles`, `HandleSuggestion` from Task 1.
- Produces: `HandleInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string })`. Renders the `<input className="input">` itself, so `SignIn` keeps its `<label className="field">` wrapping and the label still names the field.

Behavior:
- `role="combobox"`, `aria-autocomplete="list"`, `aria-expanded`, `aria-controls` the listbox, `aria-activedescendant` the highlighted option (or none). Focus stays in the input.
- On each change: clear the pending timer, abort the in-flight request, and if `handleQuery` gives a query, start a 250 ms timer that calls `suggestHandles` with a fresh `AbortController`. On arrival, show results only if that controller is still the current one. Below 2 characters, close the list.
- The list is open while there are results and it hasn't been dismissed. Escape, blur, picking, or an empty result closes it. Typing again reopens it.
- Keys: ArrowDown/ArrowUp move the highlight with wraparound (from none, ArrowDown goes to the first row). Enter with a highlighted row picks it and calls `preventDefault` so the form doesn't submit. Enter with none highlighted does nothing special. Escape closes.
- Rows: `<li role="option" className="dd-opt">` holding an avatar (an `<img alt="">` when `avatar` is set, otherwise an initial circle using the handle's first letter) and `dd-opt-text` with `dd-opt-name` = displayName (omitted when empty) and `dd-opt-sub` = `@handle`. Picking with the mouse uses `onMouseDown` + `preventDefault`, so the input doesn't blur before the pick.
- The field carries `autoComplete="username"`, `autoCapitalize="none"`, `spellCheck={false}` and `required`.

- [ ] **Step 1: Write the failing tests** in `pages.test.tsx` under `describe('login')`. Use `mockApi` with the full URL as the key, e.g. `'GET https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead?q=alic&limit=6'`, answering `{ actors: [{ did: alice, handle: 'alice.bsky.social', displayName: 'Alice', avatar: 'https://cdn.test/a.jpg' }, { did: bob, handle: 'alice.eurosky.social' }] }`. Use real timers and `findBy*` / `waitFor`.
  - `suggests handles as you type`: change the field to `alic`; `await screen.findByRole('listbox')` has 2 options; the first contains `Alice` and `@alice.bsky.social`; the combobox has `aria-expanded="true"`.
  - `fills the field with the picked handle without signing in`: click the second option. The field value is `alice.eurosky.social`, there's no listbox, and no `POST /api/login` call.
  - `picks with the keyboard`: ArrowDown, ArrowDown, Enter on the combobox. The value is `alice.eurosky.social` and no `POST /api/login` call is made. Then Enter again (nothing highlighted, list closed) and the button click submits `{ handle: 'alice.eurosky.social' }`.
  - `searches without the @`: typing `@alic` hits the `q=alic` route, and the field still shows `@alic`.
  - `does not search below two characters`: typing `a`, then waiting 400 ms (`await new Promise(r => setTimeout(r, 400))`), produces no call whose key contains `searchActorsTypeahead`.
  - `signs in as before when suggestions fail`: the route answers status 500. After typing `alic` and waiting 400 ms there's no listbox and no alert, and clicking Sign in posts `{ handle: 'alic' }`.
  - `Escape closes the suggestions`: after the list shows, `keyDown` Escape removes the listbox.
  - Existing `asks for a handle and goes to the PDS` still passes. Add a `searchActorsTypeahead?q=alice.test&limit=6` route answering `{ actors: [] }` so the unmocked 500 doesn't matter.

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run apps/web/src/pages.test.tsx -t login`
Expected: the new tests FAIL (no listbox).

- [ ] **Step 3: Implement `HandleInput.tsx` and swap it into `SignIn`.** Use `useId` for the ids. Keep the timer and controller in refs, and clean both up on unmount. Add CSS so `.handle-combo` is `position: relative` and its `.dd-menu` sits under the input at full width, plus a 28px round `.handle-avatar` (img and initial circle alike). Reuse the existing `.dd-menu` / `.dd-opt*` rules as they are.

- [ ] **Step 4: Run the tests and the typecheck**

Run: `npx vitest run && npm run typecheck`
Expected: all PASS, no type errors.

- [ ] **Step 5: Look at it in the browser.** Run `npm run dev:web` and type a real handle prefix on `/`. Check that the dropdown appears under the field, avatars load, the arrows, Enter and Escape behave, and with the network blocked the field still signs in.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/HandleInput.tsx apps/web/src/Login.tsx apps/web/src/styles.css apps/web/src/pages.test.tsx
git commit -m "feat: suggest atproto handles as you type on sign-in"
```
