# MCP Server for AI Assistants Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let people list their groups, add expenses and see their balance from ChatGPT and claude.ai through an MCP endpoint on the Afterm.at backend, signed in with their Bluesky account through an OAuth server built into the backend.

**Architecture:** A small OAuth 2.1 authorization server inside the Hono backend (`apps/server/src/oauth/`): RFC 8414 and RFC 9728 metadata, CIMD and DCR client registration, `/oauth/authorize` handing off to an approval page in the SPA, `/oauth/token` with PKCE and rotating refresh tokens, opaque tokens hashed in the existing SQLite database. The expense logic behind the REST routes moves into one shared module (`apps/server/src/expenses/`), which both the REST routes and the MCP tools (`apps/server/src/mcp/`) call. `/mcp` is a stateless MCP endpoint from the official SDK v2, gated by a bearer check over our own token store.

**Tech Stack:** Node 24 (TypeScript run directly), Hono 4, `node:sqlite`, `@modelcontextprotocol/server` v2 (+ `@modelcontextprotocol/hono` if its helpers are needed), `zod` v4 for tool schemas, React SPA (Vite), vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-mcp-server-design.md`

**Workspace:** all work happens in a git worktree on branch `mcp-server`, not on `main`.

## Global Constraints

- New npm dependencies allowed: `@modelcontextprotocol/server`, `@modelcontextprotocol/hono` (only if used), `zod`. Nothing else.
- Issuer is `config.publicUrl` (`https://afterm.at` in production). The MCP resource URL is `${publicUrl}/mcp`, exactly, everywhere (metadata, `resource` checks, token binding).
- One scope, `expenses`.
- PKCE `S256` only; `plain` and missing challenges are refused.
- Redirect URIs match exactly, and must be `https:` or `http://localhost` / `http://127.0.0.1`.
- Tokens are 32 random bytes, base64url. Only their SHA-256 is stored. Access tokens live 3600 s; refresh tokens until revoked; authorization codes 300 s and single use; pending authorization requests 600 s.
- Refresh tokens rotate on every use. Reusing a rotated refresh token more than 30 s after rotation revokes the whole connection; within 30 s it is only refused (`invalid_grant`).
- Authorization responses carry `iss` (RFC 9207), equal to the issuer.
- Unapproved DCR clients are pruned after 24 h; at most 1000 unapproved DCR clients exist at once (registration answers `503` beyond that).
- Connections are replaced on approval when the same user already has one whose redirect URI has the same host; the replaced connection's tokens stop working at once.
- Dedupe window for `add_expense`: 120 s. The check lives in the MCP tool only; `POST /api/groups/:group/expenses` is unchanged.
- Logs never contain expense titles, amounts or tokens. Tool calls log `mcp tool=<name> user=<did> group=<did|-> outcome=<ok|duplicate|<ErrorCode>>`.
- Every new web string exists in both `apps/web/src/i18n/en.ts` and `es.ts`.
- API responses and behaviour of existing routes don't change, apart from `POST /api/login` accepting `returnTo`.

## Review Focus

- **Re-adding the connector in claude.ai** registers a new DCR client: after approval, Settings shows one row for it, and the old connection's access and refresh tokens get 401 / `invalid_grant`. Pinned in Task 3.
- **Group names that contain each other** ("Home" and "Home office"): `home` picks "Home" (exact name wins over substring), `office` picks "Home office", `ho` is ambiguous and lists both. Pinned in Task 6.
- **Amount strings an assistant might send** ("10", "10.5", "10,50", "€10", "10 EUR", "-5"): the first three are accepted; the rest are a `NotAnAmount` tool error naming the expected format, never a 500. Pinned in Task 6.
- **A group whose group session expired or was never connected**: every tool answers `NotConnected` with the group's Afterm.at link, not a 500. Pinned in Task 6.
- **A CIMD `client_id` pointing at a private address** (`https://localhost/…`, `https://10.0.0.5/…`, `https://169.254.169.254/…`) or answering with a redirect, a non-JSON body or more than 64 KB: refused without following it, authorize shows the "unknown client" error page. Pinned in Task 2.

---

### Task 1: OAuth store

**Files:**
- Modify: `apps/server/src/storage/ledger-db.ts` (schema `user_version` 3: the OAuth tables)
- Create: `apps/server/src/oauth/store.ts`
- Test: `apps/server/src/oauth/store.test.ts`

**Interfaces:**
- Produces (in `oauth/store.ts`):
  ```ts
  export const ACCESS_TTL_S = 3600, CODE_TTL_S = 300, REQUEST_TTL_S = 600, REUSE_GRACE_S = 30;
  export type OAuthClient = {
    clientId: string; kind: 'cimd' | 'dcr'; name: string; redirectUris: string[];
    /** DCR clients that asked for client_secret_post/basic; hash only. */
    secretHash?: string; createdAt: string; fetchedAt?: string;
  };
  export type AuthRequest = {
    id: string; clientId: string; redirectUri: string; state?: string;
    codeChallenge: string; resource: string; scope: string; expiresAt: number;
  };
  export type Connection = {
    id: string; user: string; clientId: string; clientName: string; clientKind: 'cimd' | 'dcr';
    redirectHost: string; createdAt: string; lastUsedAt: string | null;
  };
  export type TokenPair = { accessToken: string; refreshToken: string; expiresIn: number; scope: string };
  export type AccessGrant = { user: string; connectionId: string; clientId: string; resource: string; scope: string; expiresAt: number };
  export const hashToken: (token: string) => string; // sha256 hex
  export class OAuthStore {
    constructor(db: DatabaseSync, now?: () => number);
    saveClient(c: OAuthClient): void;            // upsert by clientId
    client(clientId: string): OAuthClient | null;
    unapprovedClientCount(): number;              // DCR clients with no connection
    pruneClients(): number;                        // deletes unapproved DCR clients older than 24 h
    createRequest(r: Omit<AuthRequest, 'id' | 'expiresAt'>): AuthRequest;
    request(id: string): AuthRequest | null;       // null once expired
    deleteRequest(id: string): void;
    issueCode(requestId: string, user: string): string | null; // consumes the request
    redeemCode(code: string): (Omit<AuthRequest, 'id' | 'expiresAt'> & { user: string }) | null; // single use
    connect(user: string, client: OAuthClient, redirectUri: string): Connection; // replaces same user + redirect host
    issueTokens(connectionId: string, resource: string, scope: string): TokenPair;
    verifyAccess(token: string): AccessGrant | null; // also stamps lastUsedAt (at most once a minute)
    refresh(refreshToken: string, clientId: string): TokenPair | 'reused' | null;
    connections(user: string): Connection[];
    disconnect(user: string, connectionId: string): boolean;
    revoke(token: string, clientId: string): void; // access or refresh: removes the whole connection
  }
  ```
  Table layout is the implementer's call. Codes and requests may share a table.

- [ ] **Step 1: Write the failing tests** in `store.test.ts` against `new OAuthStore(openDatabase(':memory:'), () => clock)`:
  - `opens an existing v2 database and migrates to v3`: `PRAGMA user_version` is 3 and v2 tables survive.
  - `issues a code once`: `redeemCode(issueCode(req.id, alice)!)` returns the request fields with `user: alice`. A second `redeemCode` returns `null`. A second `issueCode(req.id, …)` returns `null`.
  - `expires requests and codes`: `request(id)` is `null` after 601 s, and `redeemCode` is `null` after 301 s.
  - `verifies access tokens until expiry`: `verifyAccess(pair.accessToken)` returns `{ user: alice, resource, scope: 'expenses' }`; it returns `null` after 3601 s and for an unknown token.
  - `stores only hashes`: no column of any `oauth` table contains `pair.accessToken` or `pair.refreshToken`.
  - `rotates refresh tokens`: `refresh(r1, clientId)` gives a new pair, and the old access token still verifies until expiry. `refresh(r1)` again within 30 s is `'reused'` and the connection survives. After 31 s, `refresh(r1)` is `'reused'` and `verifyAccess` of every token of the connection is `null`.
  - `refuses refresh from another client`: `refresh(r1, 'other')` is `null`.
  - `replaces a connection with the same redirect host`: client A (`https://claude.ai/api/mcp/auth_callback`), then client B with the same host, both for alice. `connections(alice)` has one row (B). A's tokens no longer verify. Bob's connection to A is untouched.
  - `keeps connections with different redirect hosts`: two rows.
  - `disconnect only touches the owner's connection`: `disconnect(bob, aliceConn.id)` is `false`.
  - `prunes unapproved DCR clients after a day`: a client with a connection, or a CIMD client, stays.
  - `stamps lastUsedAt`: it starts `null` and is set after `verifyAccess`.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/oauth/store.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement** the v3 migration in `openDatabase`, inside `BEGIN`/`COMMIT` like v2, and `OAuthStore` in `store.ts`. Use `randomBytes(32).toString('base64url')` and `hashToken` = sha256 hex. `connect` derives `redirectHost` from `new URL(redirectUri).host`.

- [ ] **Step 4: Run** `npx vitest run apps/server/src` and `npm run typecheck`. Expected: PASS, including the existing ledger-db tests.

- [ ] **Step 5: Commit** `feat: store for mcp oauth clients, connections and tokens`

---

### Task 2: Metadata and client registration

**Files:**
- Create: `apps/server/src/oauth/clients.ts` (DCR validation, CIMD fetch)
- Create: `apps/server/src/oauth/routes.ts` (a Hono sub-app; Task 3 adds to it)
- Test: `apps/server/src/oauth/clients.test.ts`, `apps/server/src/oauth/routes.test.ts`

**Interfaces:**
- Consumes: `OAuthStore`, `OAuthClient` (Task 1).
- Produces:
  ```ts
  // clients.ts
  export type ClientError = { error: 'invalid_client_metadata' | 'invalid_redirect_uri'; error_description: string };
  export function registerDcr(body: unknown, now: string): { client: OAuthClient; secret?: string } | ClientError;
  export function isCimdClientId(clientId: string): boolean; // https, has a path, no fragment
  export async function fetchCimd(clientId: string, fetch?: typeof globalThis.fetch): Promise<OAuthClient | null>;
  /** Stored client, a fresh CIMD fetch when missing or fetched more than 24 h ago, or null. */
  export async function resolveClient(store: OAuthStore, clientId: string, fetch?: typeof globalThis.fetch): Promise<OAuthClient | null>;
  // routes.ts
  export type OAuthDeps = { store: OAuthStore; issuer: string; resource: string; webUrl: string; fetch?: typeof globalThis.fetch };
  export function oauthRoutes(deps: OAuthDeps): Hono<Env>; // Env as in routes/app.ts (exported from there)
  ```

- [ ] **Step 1: Write the failing tests.**
  - `clients.test.ts`:
    - `registerDcr` accepts `{ client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], token_endpoint_auth_method: 'none' }` and gives `kind: 'dcr'` with no secret.
    - With `client_secret_post` it returns a `secret`, and `client.secretHash` equals `hashToken(secret)`.
    - It refuses no redirect URIs, `http://evil.test/cb`, a fragment, `javascript:`, or more than 10 URIs.
    - A missing `client_name` becomes `'Unnamed assistant'`. A name longer than 100 characters is cut to 100.
  - `fetchCimd`, with a fake fetch:
    - It accepts `https://chatgpt.com/oauth/client.json` serving `{ client_id: <same URL>, client_name: 'ChatGPT', redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'] }`.
    - It refuses a document whose `client_id` differs, a non-JSON body, and a body over 64 KB.
    - It refuses a 3xx (it uses `redirect: 'manual'`) and a fetch slower than 5 s.
    - It refuses `https://localhost/…`, `https://127.0.0.1/…`, `https://10.0.0.5/…`, `https://169.254.169.254/…` and `https://[::1]/…` before fetching (the fake fetch is never called).
  - `routes.test.ts` (sub-app mounted on a bare Hono with a fresh store):
    - `GET /.well-known/oauth-authorization-server` has the following, with every endpoint URL starting with the issuer:
      - `issuer` and `authorization_endpoint: ${issuer}/oauth/authorize`
      - `token_endpoint`, `registration_endpoint` and `revocation_endpoint`, under `/oauth/token`, `/oauth/register` and `/oauth/revoke`
      - `code_challenge_methods_supported: ['S256']`
      - `client_id_metadata_document_supported: true`
      - `authorization_response_iss_parameter_supported: true`
      - `token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic']`
      - `scopes_supported: ['expenses']`
    - `GET /.well-known/oauth-protected-resource/mcp` and `GET /.well-known/oauth-protected-resource` both return `{ resource: `${issuer}/mcp`, authorization_servers: [issuer], scopes_supported: ['expenses'], bearer_methods_supported: ['header'] }`.
    - `POST /oauth/register` answers 201 with `client_id`, `client_name`, `redirect_uris`, `token_endpoint_auth_method` and, when asked for, `client_secret`. Invalid metadata answers 400 with `ClientError`. With 1000 unapproved clients it answers 503.
    - The register log line has the client id and name only.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/oauth`. Expected: FAIL.

- [ ] **Step 3: Implement** `clients.ts` and the metadata and register routes in `routes.ts`.
  - The CIMD private-address check covers IP literals (loopback, RFC 1918, link-local, ULA, `::1`) and the names `localhost` and `*.localhost`. DNS isn't resolved.
  - Export `Env` from `routes/app.ts`.
  - `pruneClients()` runs on each registration.

- [ ] **Step 4: Run** `npx vitest run apps/server/src/oauth` and `npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: oauth metadata and client registration for mcp clients`

---

### Task 3: Authorize, approve, token, revoke, connections API

**Files:**
- Modify: `apps/server/src/oauth/routes.ts`
- Modify: `apps/server/src/routes/app.ts`: mount `oauthRoutes` (add `oauth?: OAuthDeps` to `Deps`; when present, `app.route('/', oauthRoutes(oauth))` after the `/api/*` user middleware, so `/api/oauth/*` and `/api/connections*` get `c.get('user')`)
- Modify: `apps/server/src/index.ts`: build the `OAuthStore` on `db`, with `issuer = config.publicUrl` and `resource = `${config.publicUrl}/mcp``
- Test: `apps/server/src/oauth/routes.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces (HTTP):
  - `GET /oauth/authorize` (query: `response_type=code`, `client_id`, `redirect_uri`, `code_challenge`, `code_challenge_method=S256`, `state?`, `resource?`, `scope?`)
    - Unknown client or a redirect URI that doesn't match: 400 HTML page "This assistant couldn't be identified", with no redirect.
    - Any other bad parameter: redirect to `redirect_uri?error=invalid_request|invalid_scope|invalid_target&state&iss`.
    - A missing `resource` means the MCP resource. A different one is `invalid_target`. A missing `scope` means `expenses`.
    - OK: 302 to `${webUrl}/authorize?request=<id>`.
  - `GET /api/oauth/requests/:id` returns `{ client: { name, kind, domain, redirectHost }, scope }`, where `domain` is the CIMD `client_id` host, or `null` for DCR. Expired or unknown: 404 `{ error: 'NotFound' }`.
  - `POST /api/oauth/requests/:id/approve` returns `{ redirect: '<redirect_uri>?code=…&state=…&iss=…' }` (`connect` + `issueCode`).
  - `POST /api/oauth/requests/:id/deny` returns `{ redirect: '<redirect_uri>?error=access_denied&state=…&iss=…' }` and deletes the request.
  - `POST /oauth/token` (form-encoded; client auth `none`, `client_secret_post` or `client_secret_basic` per the client)
    - `authorization_code` needs `code`, `redirect_uri`, `client_id` and `code_verifier`. `resource` is optional and must match if sent.
    - `refresh_token` needs `refresh_token` and `client_id`.
    - Success: `{ access_token, token_type: 'Bearer', expires_in: 3600, refresh_token, scope }` with `Cache-Control: no-store`.
    - Errors are RFC 6749 JSON (`invalid_grant`, `invalid_client`, `unsupported_grant_type`, `invalid_request`).
  - `POST /oauth/revoke` (form `token`, `client_id`) always answers 200.
  - `GET /api/connections` returns `{ connections: [{ id, name, domain, createdAt, lastUsedAt }] }`.
  - `DELETE /api/connections/:id` returns `{ ok: true }`, or 404.

- [ ] **Step 1: Write the failing tests** in `routes.test.ts`, mounted through `createApp` with fakes as in `routes/app.test.ts` and a signed session cookie. Each test is named for its behaviour:
  - **Full flow**
    - Register, authorize, then `GET` the request (it shows the client name).
    - Approve: the redirect has `code`, the same `state`, and `iss` equal to the issuer.
    - Exchange the code with the right `code_verifier`: 200 with tokens, and `store.verifyAccess` gives alice.
  - **PKCE**
    - The wrong verifier is `invalid_grant`.
    - `code_challenge_method=plain` redirects with `invalid_request`.
    - A missing challenge redirects with `invalid_request`.
  - **Exactness**
    - Authorize with an unregistered `redirect_uri` answers 400 HTML, with no `Location` header.
    - A token request whose `redirect_uri` differs from the authorize one is `invalid_grant`.
    - `resource=https://evil.test/mcp` redirects with `invalid_target`.
  - **Code reuse:** a second exchange of the same code is `invalid_grant`.
  - **Secrets:** a `client_secret_post` client without its secret is `invalid_client`; with it the request succeeds.
  - **Refresh:** a rotated pair comes back. Reuse after 31 s gives `invalid_grant` and kills the connection: `GET /api/connections` is empty.
  - **Re-adding the connector** (Review Focus): two DCR registrations with the same redirect host, both approved by alice. `/api/connections` has one row, and the first access token no longer verifies.
  - **Deny:** the redirect has `error=access_denied`, and approving afterwards is a 404.
  - **Signed out:** `GET /api/oauth/requests/:id` with no cookie answers 401 `AuthRequired`.
  - **Revoke:** `POST /oauth/revoke` with the refresh token empties `/api/connections`.
  - **Ownership:** `DELETE /api/connections/:id` by bob on alice's connection answers 404.
  - **Logs:** approve, revoke and reuse each log one line with user, client id and event, and no tokens.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/oauth`. Expected: FAIL.

- [ ] **Step 3: Implement** the routes. PKCE: `base64url(sha256(code_verifier)) === codeChallenge`. Compare secrets with `timingSafeEqual` on the hashes. `/oauth/token` and `/oauth/revoke` read `c.req.parseBody()`.

- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: authorize, approve and token endpoints for mcp clients`

---

### Task 4: Login brings you back to the approval page

**Files:**
- Modify: `apps/server/src/routes/app.ts` (`POST /api/login`, `GET /oauth/callback`)
- Test: `apps/server/src/routes/app.test.ts`

**Interfaces:**
- Produces: `POST /api/login` accepts an optional `returnTo`. It is kept only when it matches `/^\/authorize\?request=[A-Za-z0-9_-]{1,64}$/`. It is stored in an httpOnly cookie `afterm_return` (path `/oauth`, 600 s, Lax, secure as the session cookie). `/oauth/callback` redirects to `${webUrl}${returnTo}` when that cookie is set, and clears it. Otherwise it behaves as today.

- [ ] **Step 1: Write the failing tests:**
  - `login returns to the approval page`: the callback's `Location` is `${webUrl}/authorize?request=abc`.
  - `ignores other returnTo values`: `https://evil.test`, `//evil.test`, `/settings` and `/authorize?request=a&x=1` all land on `${webUrl}/`.
  - `a failed login still goes to /?error=login`.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/routes/app.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** it.

- [ ] **Step 4: Run** the same command. Expected: PASS.

- [ ] **Step 5: Commit** `feat: return to the assistant approval page after sign-in`

---

### Task 5: Shared expense module

The REST routes' group-opening, ledger view, expense add and history logic moves out of `createApp` so the MCP tools call the same code. This is a refactor: existing route tests must pass unchanged.

**Files:**
- Create: `apps/server/src/expenses/service.ts`
- Modify: `apps/server/src/routes/app.ts` (`member`, `ledgerView`, `memberDids`, `author`, `recordHistory`, `boundedHistory`, `tookPart`, the expenses route and `/api/summary` call the module)
- Modify: `packages/shared/src/ledger.ts` (add `usualCurrency`), `apps/web/src/AddExpense.tsx:31` (use it)
- Test: `apps/server/src/expenses/service.test.ts`, `packages/shared/src/ledger.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // packages/shared/src/ledger.ts
  /** The currency of the newest item that has content, or 'EUR'; what the add form starts with. */
  export function usualCurrency(items: readonly LedgerItem[]): string;
  // apps/server/src/expenses/service.ts
  export type Opened = { ok: true; session: GroupSession; member: Member } | { ok: false; error: 'NotConnected' | 'NotAMember' };
  export type LedgerView = { items: LedgerItem[]; balances: Balances; transfers: Transfer[] };
  export type HistoryOutcome = 'written' | 'pending' | 'notInvolved';
  export type Added =
    | { ok: true; uri: string; cid: string; item: LedgerItem; history: HistoryOutcome }
    | { ok: false; errors: FieldError[] };
  export type ExpenseDeps = { auth: AuthService; storage: GroupStorage; ledger: LedgerStore; history: HistoryService; historyTimeoutMs: number };
  export function createExpenses(deps: ExpenseDeps): {
    open(user: string, group: string): Promise<Opened>;
    view(s: GroupSession): Promise<LedgerView>;
    memberDids(s: GroupSession): Promise<string[]>;
    addExpense(s: GroupSession, draft: ExpenseDraft): Promise<Added>;
    /** The user's net per currency (positive is owed, negative owes) and the transfers they're in. */
    balanceOf(view: LedgerView, user: string): { balance: Record<string, number>; transfers: Transfer[] };
  };
  export type Expenses = ReturnType<typeof createExpenses>;
  ```
  `history` is `'pending'` when the user took part but the entry wasn't written: no personal session, a failure, or still running past the timeout.

- [ ] **Step 1: Write the failing tests:**
  - `usualCurrency`: `[]` gives `'EUR'`; it is the newest item's currency in `resolveLedger` order; deleted items are skipped.
  - `service.test.ts`, with the fakes from `routes/fakes.test-util.ts`:
    - `open` returns `NotConnected` without a group session and `NotAMember` for a non-member.
    - `addExpense` with an equal split writes one entry.
    - `history` is `'written'` with a personal session and `'pending'` when `FakeAuth.personalAgent` returns null. Add a `noPersonal` set to `FakeAuth` for this.
    - `balanceOf` after alice pays 30 EUR split among three gives `{ EUR: 2000 }` for alice and `{ EUR: -1000 }` for bob.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/expenses packages/shared`. Expected: FAIL.

- [ ] **Step 3: Implement** the module by moving the code out of `app.ts`, without copying it. Then make the routes call the module.

- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS, with `app.test.ts` untouched.

- [ ] **Step 5: Commit** `refactor: move expense logic out of the routes`

---

### Task 6: Tool logic

The three tools as plain functions, testable without MCP.

**Files:**
- Modify: `apps/server/src/profiles.ts`. Keep display names from the same `getProfiles` answer: `createProfiles()` returns `{ avatars: AvatarLookup; displayNames: (dids: string[]) => Promise<Record<string, string>> }`. `createAvatarLookup` stays as a wrapper, so existing callers and tests keep working.
- Create: `apps/server/src/mcp/tools.ts`
- Test: `apps/server/src/mcp/tools.test.ts`

**Interfaces:**
- Consumes: `Expenses` (Task 5), `AuthService`, `GroupStorage`.
- Produces:
  ```ts
  export type ToolDeps = {
    auth: AuthService; storage: GroupStorage; expenses: Expenses;
    displayNames: (dids: string[]) => Promise<Record<string, string>>;
    webUrl: string; now?: () => number;
  };
  export type ToolError = { ok: false; code: 'NotFound' | 'Ambiguous' | 'NotConnected' | 'NotAMember' | 'UnknownMember' | 'NotAnAmount' | 'TooManyDecimals' | 'AmountTooLarge' | 'UnknownCurrency' | 'Invalid'; message: string; candidates?: GroupRef[]; members?: PersonRef[]; errors?: FieldError[] };
  export type GroupRef = { id: string; name: string; handle?: string; connected: boolean; url: string };
  export type PersonRef = { did: string; handle?: string; displayName?: string };
  export type GroupListing = GroupRef & { members?: PersonRef[]; usualCurrency?: string };
  export type Money = { minor: number; currency: string; text: string }; // text from formatAmount
  export function listGroups(d: ToolDeps, user: string, query?: string): Promise<{ ok: true; groups: GroupListing[] }>;
  export function addExpense(d: ToolDeps, user: string, input: {
    group: string; title: string; amount: string; currency?: string;
    paidBy?: string; participants?: string[]; allowDuplicate?: boolean;
  }): Promise<{ ok: true; status: 'added' | 'duplicate'; group: GroupRef; expense: { uri: string; title: string; amount: Money; paidBy: PersonRef; participants: PersonRef[] }; balance: Money[]; historyNote?: string } | ToolError>;
  export function getBalance(d: ToolDeps, user: string, input: { group: string }): Promise<{ ok: true; group: GroupRef; balance: Money[]; transfers: { from: PersonRef; to: PersonRef; amount: Money }[] } | ToolError>;
  ```
- The group list and each group's `name` come from the same sources as `GET /api/groups`: `displayName`, else `handle`, else `did`. `url` is `${webUrl}/groups/<encoded did>`.
- Group lookup (shared by `addExpense` and `getBalance`), first match wins:
  1. DID, exact.
  2. Handle, exact, case-insensitive, with or without a leading `@`.
  3. Name, exact, case-insensitive.
  4. A unique case-insensitive substring of name or handle.
- When there's no match, the error is `NotFound` with all groups as `candidates`. When several match at the same step, it is `Ambiguous` with those matches.
- Members (`paidBy`, `participants`) are given as a DID or a handle (case-insensitive, `@` optional) and must be current members. Otherwise the error is `UnknownMember` with `members`.
- Dedupe: an existing expense counts as the same when all of these hold:
  - it is not deleted and `createdBy === user`;
  - `now - createdAt <= 120 s`;
  - title (trimmed, case-insensitive), amount, currency and paidBy are equal;
  - its participants are the same set.
- `historyNote` when `history === 'pending'`: "Your private history entry will be waiting for you to confirm next time you open Afterm.at."

- [ ] **Step 1: Write the failing tests** with fakes and an in-memory ledger. Members: alice (`alice.test`, "Alice"), bob (`bob.test`, "Bob"), carol.
  - `adds with defaults`. Input: `{ group: 'household', title: 'Beer', amount: '10' }` in a group with an earlier EUR expense.
    - The expense is 1000 EUR, paid by alice, split equally among all three.
    - `status: 'added'` and `balance` comes back as `Money[]`.
  - `narrows participants and payer`: `participants: ['@bob.test', 'alice.test']` and `paidBy: 'BOB.TEST'`.
  - `UnknownMember lists members`: `participants: ['dave.test']`.
  - `dedupes within 120 s`:
    - Repeating the same input at +60 s is `status: 'duplicate'` with the same `uri`, and the ledger still has one entry.
    - At +121 s it is a new add.
    - With `allowDuplicate: true` it is a new add.
    - With a different participant set it is a new add.
  - `dedupe counts an expense added in the web app` (created through `expenses.addExpense` directly).
  - Review Focus, names: with groups "Home" and "Home office", `home` gives Home, `office` gives Home office, and `ho` is `Ambiguous` with both.
  - Review Focus, amounts: `'10'`, `'10.5'` and `'10,50'` are accepted. `'€10'`, `'10 EUR'` and `'-5'` are `NotAnAmount`, and the message says `use digits like 12.50`. `'1.234'` in EUR is `TooManyDecimals`. `currency: 'XYZ'` is `UnknownCurrency`.
  - Review Focus, not connected: every tool returns `NotConnected` with `candidates[0].url` set, for a group listed by `storage.myGroups` without a group session.
  - `NotAMember` after the user left.
  - `historyNote` is present when there's no personal session and absent otherwise.
  - `listGroups`:
    - Connected groups have `members` with handles and display names, and `usualCurrency`.
    - Unconnected ones have neither, and `connected: false`.
    - `query` filters by name or handle.
    - Without a personal session, only connected groups are listed.
  - `getBalance`: alice's balance as `Money[]` (`text` like `-30.00 EUR`), and only the transfers alice is in.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/mcp apps/server/src/profiles.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `tools.ts` and the profile change. Map `parseAmount`'s `AmountError` codes to the tool codes, and append "use digits like 12.50" to `NotAnAmount`.

- [ ] **Step 4: Run** the same command and `npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: mcp tool logic for groups, expenses and balances`

---

### Task 7: MCP endpoint

**Files:**
- Modify: `apps/server/package.json` (add `@modelcontextprotocol/server`, `zod`; `@modelcontextprotocol/hono` only if used)
- Create: `apps/server/src/mcp/server.ts`
- Modify: `apps/server/src/routes/app.ts` (`Deps.mcp?: McpDeps`; mount at `/mcp`), `apps/server/src/index.ts` (wire `createProfiles`, the tool deps and the OAuth store)
- Test: `apps/server/src/mcp/server.test.ts`

**Interfaces:**
- Consumes: `OAuthStore.verifyAccess` (Task 1), the tool functions (Task 6).
- Produces:
  ```ts
  export type McpDeps = { store: OAuthStore; tools: ToolDeps; resource: string; issuer: string };
  export function mcpRoutes(deps: McpDeps): Hono; // handles ALL /mcp
  ```
- Tool names: `list_groups`, `add_expense`, `get_balance`. Input schemas are zod v4 and match the Task 6 inputs. `amount` is a string with the description "Decimal amount in the currency's units, digits only, e.g. 12.50".
- Tool descriptions must tell the assistant to:
  - call `list_groups` when the group name is unsure;
  - pass `participants` only when the person named people;
  - send `allowDuplicate` only after the person confirms a second identical expense;
  - tell the person their new balance from the result.
- A successful result has `structuredContent` (the Task 6 object) and one text block. For an add: `Added "Beer" (10.00 EUR) to Household, split among 3. Your balance there: -30.00 EUR.` A duplicate says `Already added a minute ago:`, and `historyNote` is appended when present. A `ToolError` comes back as `isError: true` with its message and `structuredContent`.
- Auth:
  - No token, an unknown or expired token, or a token whose `resource` isn't `deps.resource`: 401 with `WWW-Authenticate: Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource/mcp", scope="expenses"`.
  - A request with an `Origin` header other than the issuer's origin: 403.
  - Use the SDK's `requireBearerAuth` / `createMcpHandler`, passing the user through `authInfo.extra.user`. Check the exact v2 API names against the installed package's types before writing.
- Every tool call logs one line per the Global Constraints format.

- [ ] **Step 1: Write the failing tests.** Use real MCP JSON-RPC over `app.request('/mcp', …)`, with `initialize` then `tools/call`:
  - `401 without a token`, with the exact `WWW-Authenticate` value.
  - `401 for an expired token` at +3601 s.
  - `401 for a token bound to another resource`.
  - `403 for a foreign Origin`.
  - `tools/list returns the three tools`, each with an `inputSchema`.
  - `add_expense end to end`: the text says `Your balance there:`, and `structuredContent.status` is `'added'`.
  - `tool error`: `add_expense` on an unknown group gives `isError: true` and `structuredContent.code` `'NotFound'`.
  - `logs one line per call`: the line has the tool, user, group and outcome, and not the title or the amount.

- [ ] **Step 2: Run** `npx vitest run apps/server/src/mcp/server.test.ts`. Expected: FAIL.

- [ ] **Step 3: Install** the dependencies with `npm install -w @aftermath/server @modelcontextprotocol/server zod`, then implement `server.ts` and the wiring.

- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Smoke test locally**:
  - Start `npm run dev:server` with the local group host running.
  - Run `npx @modelcontextprotocol/inspector`, connect to `http://127.0.0.1:3000/mcp`, and go through OAuth in the browser.
  - Call `list_groups`, then `add_expense` on a connected group, then `get_balance`.
  - Expected: the balance moves by the expected share, and the expense shows in the web app.

- [ ] **Step 6: Commit** `feat: mcp endpoint with list_groups, add_expense and get_balance`

---

### Task 8: Approval page in the web app

**Files:**
- Create: `apps/web/src/Authorize.tsx`
- Modify: `apps/web/src/router.ts` (route `{ page: 'authorize'; request: string }` for `/authorize?request=…`), `apps/web/src/App.tsx` (render it; when signed out on that path, render `Login` with `returnTo`), `apps/web/src/Login.tsx` (pass `returnTo` to `api.login`), `apps/web/src/api.ts` (`authRequest(id)`, `approveRequest(id)`, `denyRequest(id)`, and `login(handle, returnTo?)`), `apps/web/src/i18n/en.ts`, `es.ts`
- Test: `apps/web/src/authorize.test.tsx`

**Interfaces:**
- Consumes: the Task 3 `/api/oauth/requests/:id*` endpoints and the Task 4 `returnTo`.
- Copy (en):
  - Title: "Connect {name} to Afterm.at"
  - "It will be able to:" followed by "See your groups and balances" and "Add expenses as you".
  - For CIMD: "{name} · verified as {domain}". For DCR: "{name} (name given by the app) · will send you back to {redirectHost}".
  - Buttons: "Allow" and "Deny".
  - Expired: "This request has expired. Start connecting again from your assistant."
- On Allow or Deny, the page calls `location.assign(redirect)`.

- [ ] **Step 1: Write the failing tests:**
  - It shows the client name and the CIMD domain.
  - It shows the unverified wording for DCR.
  - Allow calls approve and assigns the redirect.
  - Deny calls deny.
  - A 404 shows the expired message.
  - Signed out, `/authorize?request=abc` renders the login, and submitting calls `api.login(handle, '/authorize?request=abc')`.
  - The i18n key-parity test passes.

- [ ] **Step 2: Run** `npx vitest run apps/web`. Expected: FAIL.

- [ ] **Step 3: Implement** it in the existing page style (`PageHead`, `Button` from `bits.tsx`).

- [ ] **Step 4: Run** `npx vitest run apps/web` and `npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: approval page for connecting an assistant`

---

### Task 9: Connected assistants in Settings

**Files:**
- Modify: `apps/web/src/Settings.tsx`, `apps/web/src/api.ts` (`connections()`, `disconnect(id)`), `apps/web/src/i18n/en.ts`, `es.ts`
- Test: `apps/web/src/pages.test.tsx` (or a new `settings.test.tsx` next to it)

**Interfaces:**
- Consumes: `GET /api/connections` and `DELETE /api/connections/:id` (Task 3).
- Copy (en):
  - Section title: "Connected assistants"
  - Row: "{name}", then "Connected {date} · last used {date|never}", and a "Disconnect" button.
  - Empty: "No assistants connected. To add one, add https://afterm.at/mcp as a connector in ChatGPT or Claude." The URL is `${location.origin}/mcp`.

- [ ] **Step 1: Write the failing tests:**
  - It lists the rows.
  - Disconnect calls `DELETE` and removes the row.
  - The empty state shows the connector URL.
  - A failed disconnect keeps the row and shows the error through `errorText`.

- [ ] **Step 2: Run** `npx vitest run apps/web`. Expected: FAIL.

- [ ] **Step 3: Implement** it.

- [ ] **Step 4: Run** `npx vitest run apps/web` and `npm run typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: list and disconnect connected assistants in settings`

---

### Task 10: Routing, docs and live check

**Files:**
- Modify: `deploy/web.Caddyfile`: `@backend path /api/* /oauth/* /oauth-client-metadata.json /jwks.json /mcp /.well-known/oauth-*`
- Modify: `README.md` (a short "Assistants (MCP)" section: the connector URL, the tools, revoking in Settings), `docs/e2e.md` (a manual check with claude.ai and ChatGPT)

- [ ] **Step 1: Check the Caddy config** with `docker run --rm -v "$PWD/deploy/web.Caddyfile:/etc/caddy/Caddyfile" caddy:2 caddy validate --config /etc/caddy/Caddyfile`. Expected: `Valid configuration`.

- [ ] **Step 2: Write** the README section and the e2e checklist. The checklist covers:
  1. Add `https://afterm.at/mcp` in claude.ai (Settings → Connectors → Add custom connector) and approve.
  2. "Add 10 euros for Beer to household": the reply gives the new balance.
  3. The same in ChatGPT (developer mode connector).
  4. Disconnect in Settings: the next tool call asks to reconnect.
  5. Re-add in claude.ai: one row in Settings.

- [ ] **Step 3: Run** `npm test` and `npm run typecheck`. Expected: PASS.

- [ ] **Step 4: Commit** `chore: route mcp and oauth discovery to the backend, document assistants`

Deploying and the live e2e check happen after merge, and only when Nico asks.
