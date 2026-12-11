# Assistants How-to Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tell people they can use Afterm.at from ChatGPT or Claude, and show them how, on a public `/assistants` page linked from the landing page, Home and Settings.

**Architecture:** A new public page component `Assistants.tsx`, routed before the sign-in gate like `Privacy`. The landing page gets a fourth promise, Home gets a card that can be dismissed, and Settings gets a link. All copy lives in `i18n/en.ts` and `i18n/es.ts`.

**Tech Stack:** React 19 + Vite SPA, Vitest + Testing Library (jsdom), npm workspaces.

**Spec:** `docs/superpowers/specs/2026-12-11-assistants-howto-design.md`

## Global Constraints

- The page is public: it renders signed in or signed out, like `/privacy`.
- The connector URL shown is `${location.origin}/mcp`.
- Every string goes in both `en.ts` and `es.ts`. Spanish is rioplatense (vos), like the rest of `es.ts`.
- Each assistant's section links to its official help article:
  - Claude: `https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp`
  - ChatGPT: `https://help.openai.com/en/articles/12584461-connectors-in-chatgpt`
- The Home card is hidden while `api.connections()` is loading, when it fails, when it returns any connection, or when `localStorage['afterm.assistantsCard'] === 'dismissed'`.
- No new dependencies. Icons come from `icons.ts`.
- Run tests with `npx vitest run <file>` from the repo root, and the type check with `npm run typecheck -w apps/web`.

## Review Focus

- Clipboard unavailable or refused (http, an old browser, permission denied): the URL stays visible and selectable, and a "Select and copy it" note appears instead of a crash. Tested in Task 1.
- Signed-out reader clicks "Connected assistants" in Settings: they land on the sign-in page, not an error. The link points at `/settings`, and the existing gate handles it. Tested in Task 1.
- `/assistants/` with a trailing slash routes the same as `/assistants`. Tested in Task 1.
- `GET /api/connections` fails on Home: no card, no error banner. Tested in Task 3.
- Spanish page: no English text left over. Covered by the type checker, since `es` must match the `Dict` type. Task 1 also checks the Spanish heading.

---

### Task 1: Public `/assistants` page

**Files:**
- Modify: `apps/web/src/router.ts` (add `paths.assistants = '/assistants'`, the `{ page: 'assistants' }` Route, and matching for `/assistants` and `/assistants/`)
- Modify: `apps/web/src/App.tsx` (render `<Assistants />` next to the `privacy` early return)
- Create: `apps/web/src/Assistants.tsx`
- Modify: `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/es.ts` (new `assistants` block)
- Modify: `apps/web/src/styles.css` (styles for the URL box and the steps; reuse `.landing`, `.card.panel`, `.policy` where they fit)
- Test: `apps/web/src/pages.test.tsx` (new `describe('assistants page')`)

**Interfaces:**
- Produces: `paths.assistants: '/assistants'`, `export function Assistants(): JSX.Element`, and `t.assistants.*` strings, including `t.assistants.linkLabel` ("How to connect" / "Cómo conectarlo"), which Tasks 2 to 4 reuse.

Page structure, in order:
1. Header like Privacy's (wordmark link home, `LanguageSwitch`).
2. h1 `t.assistants.title` ("Use Afterm.at from your AI assistant" / "Usá Afterm.at desde tu asistente de IA"), then the lede and the example exchange.
3. What it can do: list groups, add expenses (equal split, you paid), show your balance. It can't edit or delete.
4. The URL in a `<code>` and a "Copy" button. On success show "Copied" (`role="status"`). If `navigator.clipboard?.writeText` is missing or rejects, show "Select and copy it".
5. "Before you start": connect each group once in Afterm.at.
6. h2 Claude: an ordered list (Settings → Connectors → Add custom connector → paste the URL → Add → Connect → approve on Afterm.at). Then a note: the Free plan allows one custom connector, and on Team or Enterprise an owner adds it first. Then the help link.
7. h2 ChatGPT: an ordered list (Settings → Apps → Advanced settings → turn on Developer mode → Create → name it "Afterm.at", paste the URL, keep OAuth → approve on Afterm.at). Then a note: on workspace accounts an admin has to allow it. Then the help link.
8. h2 Other assistants: any MCP client that supports OAuth, with the same URL.
9. Disconnect: a sentence with a link to `paths.settings` ("Settings → Connected assistants").
10. `Footer`.

- [ ] **Step 1: Write the failing tests** in `pages.test.tsx`, using the file's `at()` and `mockApi`:

```tsx
describe('assistants page', () => {
  it('shows the connector url and steps signed out', async () => {
    mockApi({ 'GET /api/me': { status: 401, json: { error: 'Unauthorized' } } });
    at('/assistants');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Use Afterm.at from your AI assistant' })).toBeTruthy();
    expect(screen.getByText(`${location.origin}/mcp`)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Claude' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'ChatGPT' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Connected assistants/ }).getAttribute('href')).toBe('/settings');
  });
  it('routes with a trailing slash', ...);            // at('/assistants/') → same h1
  it('copies the url', ...);                          // stub navigator.clipboard.writeText → resolves; click "Copy"; expect called with `${location.origin}/mcp` and status "Copied"
  it('falls back when the clipboard is refused', ...); // writeText rejects → status "Select and copy it", the url is still shown
  it('reads in spanish', ...);                        // language set to es as other es tests do → h1 "Usá Afterm.at desde tu asistente de IA"
});
```

Use the `/api/me` mock key the existing signed-out tests use. Check the `privacy policy` describe block.

- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages.test.tsx -t "assistants page"`. Expected: FAIL (heading not found).
- [ ] **Step 3: Implement** the router entry, the App early return (`if (route.page === 'assistants') return <Assistants />;`), the `Assistants` component, the i18n blocks and the styles.
- [ ] **Step 4: Run** the same command plus `npm run typecheck -w apps/web`. Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat: public page with steps to connect chatgpt and claude`

### Task 2: Landing page promise

**Files:**
- Modify: `apps/web/src/Login.tsx` (the `PROMISES` key union gains `'assistants'`, with icon `'person'` (or a better fit from `icons.ts`) and bg `'var(--pink)'` or another existing tint. Render a link after the text when the key is `assistants`.)
- Modify: `apps/web/src/i18n/en.ts`, `es.ts`: `login.promises.assistants = { title: 'Works with ChatGPT and Claude', text: 'Add expenses and check balances by asking your AI assistant.' }` (and Spanish: `'Funciona con ChatGPT y Claude'`, `'Sumá gastos y mirá saldos pidiéndoselo a tu asistente de IA.'`)
- Modify: `apps/web/src/styles.css` only if four promises wrap badly. `flex: 1 1 260px` should already give 2×2 or 4 across.
- Test: `apps/web/src/pages.test.tsx`

**Interfaces:**
- Consumes: `paths.assistants` and `t.assistants.linkLabel` from Task 1.

- [ ] **Step 1: Write the failing test** `it('advertises assistants on the landing page')`. Signed out at `/`, expect the heading `'Works with ChatGPT and Claude'`, and a link named `/How to connect/` with `href === '/assistants'`.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the test and the type check. Expected: PASS.
- [ ] **Step 5: Commit** `feat: mention assistant support on the landing page`

### Task 3: Home card

**Files:**
- Create: `apps/web/src/AssistantsCard.tsx`, exporting `function AssistantsCard(): JSX.Element | null`
- Modify: `apps/web/src/Home.tsx` (render `<AssistantsCard />` between the tiles and the invites)
- Modify: `en.ts`, `es.ts`: `home.assistantsCard = { title: 'Add expenses by talking to ChatGPT or Claude', text: 'Connect your assistant once, then just tell it what you paid.', dismiss: 'Dismiss' }` (and Spanish: `'Sumá gastos hablándole a ChatGPT o Claude'`, `'Conectá tu asistente una vez y después contale qué pagaste.'`, `'Descartar'`)
- Modify: `styles.css` (the card, with the dismiss button top-right)
- Test: `apps/web/src/pages.test.tsx` (new `describe('home assistants card')`)

**Interfaces:**
- Consumes: `api.connections()` (exists), `paths.assistants`, `t.assistants.linkLabel`.
- Storage key: `'afterm.assistantsCard'`, value `'dismissed'`.

Behavior: if dismissed in storage, render nothing and don't call the API. Otherwise render nothing until `api.connections()` resolves. Then show the card only if `connections.length === 0`. A rejected call means show nothing. The dismiss button is an `aria-label`led ✕. It sets the storage key and hides the card.

- [ ] **Step 1: Write the failing tests**, signed in at `/` with the usual Home mocks plus `GET /api/connections`:
  - `shows the card when no assistant is connected`: `{ connections: [] }`, then expect the heading `'Add expenses by talking to ChatGPT or Claude'` and a link to `/assistants`.
  - `hides the card when an assistant is connected`: one connection. After `await waitFor` on a call to `/api/connections`, `queryByText(title)` is null.
  - `hides the card when connections fail`: status 500, then the card is null and there is no `.error` text from it.
  - `dismisses for good`: click `Dismiss`, the card is gone and `localStorage.getItem('afterm.assistantsCard') === 'dismissed'`. Render again: the card is null and `/api/connections` is not requested.
- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages.test.tsx -t "home assistants card"`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the whole `pages.test.tsx` (existing Home tests must still pass: `/api/connections` isn't mocked there and returns 500, which means no card) and the type check. Expected: PASS.
- [ ] **Step 5: Commit** `feat: home card pointing to assistant setup`

### Task 4: Settings link and README

**Files:**
- Modify: `apps/web/src/Settings.tsx` (`ConnectedAssistants`: a `Link` to `paths.assistants` with `t.assistants.linkLabel`, always shown under the hint. Replace the empty-state sentence with `t.settings.assistantsEmpty` ("No assistants connected yet." / "Todavía no hay asistentes conectados."). Remove `assistantsEmptyBefore` and `assistantsEmptyAfter` from both dicts.)
- Modify: `README.md`, "Assistants (MCP)": add a line saying the steps for users are at `https://afterm.at/assistants`.
- Test: `apps/web/src/settings.test.tsx`

**Interfaces:**
- Consumes: `paths.assistants`, `t.assistants.linkLabel`.

- [ ] **Step 1: Update or write the tests.** With no connections: the text `'No assistants connected yet.'` and a link `/How to connect/` with `href` `/assistants`. With one connection: the link is still there. Fix any existing assertion on the old empty-state text.
- [ ] **Step 2: Run** `npx vitest run apps/web/src/settings.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the change and the README line.
- [ ] **Step 4: Run** `npx vitest run` (the whole suite) and `npm run typecheck -w apps/web`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat: link settings to assistant setup steps`
