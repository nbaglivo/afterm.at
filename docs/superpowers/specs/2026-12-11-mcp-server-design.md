# MCP server for AI assistants

Date: 2026-12-11

## Intent

People should be able to keep their shared expenses up to date by talking to the
AI assistant they already use (ChatGPT, claude.ai) instead of opening Afterm.at.
The typical exchange:

> "Add 10 euros for Beer to household"
> "Added. Your balance there is -30 now."

The backend gets an MCP endpoint with three tools: list my groups, add an
expense to a group, see my balance in a group. Assistants connect to it as
remote MCP connectors, so Afterm.at becomes an OAuth authorization server that
signs people in with their existing Bluesky (atproto) login.

## Goals

- Works as a custom connector in ChatGPT and claude.ai (and any MCP client that
  follows the 2025-11-25 authorization spec).
- Three tools: list groups (to pick one, or to confirm a named one exists), add
  an expense, see the caller's balance in a group.
- Adding an expense returns the caller's new balance in that group, so the
  assistant can answer in one turn.
- An expense added through an assistant is the same as one added in the web app:
  same validation, same ledger, same authorship (`createdBy` is the person), same
  history entry on their PDS when they hold a personal session (see Tools).
- An assistant stays connected until the person disconnects it. Settings lists
  connected assistants, each with a Disconnect button.

## Non-goals

- Editing or deleting expenses, payments, settling up, creating groups, inviting
  or joining through the assistant. They stay in the web app.
- Percent or exact-amount splits by voice. Only equal splits.
- Connecting a group (the per-group atproto approval) from the assistant. The
  person does that once in the web app.
- Clients that can't do OAuth (static API keys, personal access tokens).
- A separate identity provider or a second service.

## Anti-goals

- An assistant adding an expense twice because it retried a slow call.
- A token that works for anything beyond these tools, or for a resource other
  than this MCP endpoint.
- A token that keeps working after the person clicks Disconnect.
- A misleading approval page: a client must not be able to pass itself off as
  another (e.g. claim to be "Claude" while redirecting elsewhere).
- Expense logic forked between the REST routes and the MCP tools.

## Constraints

- One 1 GB server shared with the group host: no new container, little extra
  memory. Node 24, Hono backend, SQLite (`node:sqlite`) already in use
  (`afterm.db`, schema by `user_version`).
- Production is behind Caddy at afterm.at; `deploy/web.Caddyfile` sends only
  `/api/*`, `/oauth/*`, `/oauth-client-metadata.json` and `/jwks.json` to the
  backend, everything else to the SPA.
- The ledger opens only through a member's group session (`auth.groupAgent`).
  Group sessions survive a web logout. Listing groups that aren't connected yet
  needs the personal session, which a web logout ends.
- MCP authorization spec 2025-11-25: protected resource metadata (RFC 9728),
  authorization server metadata (RFC 8414), PKCE S256 required, resource
  indicators (RFC 8707) sent by clients and checked by the server, exact
  redirect URI matching, rotating refresh tokens for public clients, 401 with
  `WWW-Authenticate: Bearer resource_metadata=…` on a missing or bad token.
- Client registration: ChatGPT supports Client ID Metadata Documents (CIMD) and
  Dynamic Client Registration (DCR); claude.ai supports DCR and CIMD. Both must
  work. ChatGPT also expects `iss` in the authorization response (RFC 9207) for
  its stable redirect URL.

## Approaches considered

- **Authorization server built into the backend (picked).** A few endpoints in
  Hono (metadata, registration, authorize, token, revoke), the approval page in
  the SPA reusing Bluesky sign-in, opaque tokens hashed in SQLite. No new
  service, almost no memory. Costs: we own security-sensitive code, so it needs
  thorough tests.
- **Embedded library (`oidc-provider`).** Well tested and covers the edge cases,
  but heavy (Koa, more memory) and still needs glue to use Bluesky sign-in as
  the login. More than three tools need.
- **Hosted identity provider (Auth0, WorkOS, Stytch).** Doesn't speak atproto
  sign-in, so the bridge is still ours. Adds cost and a third party holding user
  identities.

The MCP endpoint itself uses the official SDK v2 (`@modelcontextprotocol/server`
with `@modelcontextprotocol/hono`), stateless (`createMcpHandler`), with its
`requireBearerAuth` gate over our own token verifier. The SDK no longer ships
authorization server helpers for new code, which is why the server part is ours.

## Decisions

### Connecting an assistant

1. The person adds `https://afterm.at/mcp` as a connector.
2. The client calls `/mcp` without a token and gets a 401 pointing at the
   protected resource metadata, which names afterm.at as the authorization
   server.
3. The client registers: either its `client_id` is a CIMD URL (fetched,
   validated and cached), or it uses DCR at the registration endpoint.
4. `/oauth/authorize` validates the request (client, exact redirect URI, PKCE
   S256, `resource` equal to the MCP endpoint URL), stores it as a pending
   request for a few minutes, and sends the browser to an approval page in the
   SPA.
5. If the person isn't signed in, the page asks them to sign in with Bluesky as
   usual, and sign-in brings them back to the approval page. (Today the login
   callback always lands on `/`; it needs a return path, kept server-side or in
   the signed login state, never an open redirect.)
6. The page shows who is asking and what they get: "Allow Claude to see your
   groups and balances, and add expenses as you?". It shows the client's name
   and the domain it will send you back to. A CIMD client shows its
   `client_id` domain; a DCR client is labelled as unverified ("self-declared
   name"). Approve or Deny.
7. Approve issues an authorization code bound to the user, client, redirect URI,
   PKCE challenge and resource, and redirects with `code`, `state` and `iss`.
8. `/oauth/token` exchanges the code (PKCE checked) for an access token and a
   refresh token. Refresh tokens rotate on every use; reusing an old one revokes
   the whole connection.

### Tokens and connections

- One **connection** per person and client: what Settings lists, and what
  Disconnect removes. Connections are keyed by `client_id`. DCR clients (such as
  claude.ai) may register a new `client_id` each time a connector is re-added,
  so on approval a person's existing connection whose redirect URI has the same
  host is replaced: its tokens are revoked at once and Settings keeps one row.
  The redirect host is the trusted key (tokens go there; the name is
  self-declared). *(Builder's call, settled in review.)*
- Access tokens are opaque random strings, short-lived (about an hour). Refresh
  tokens are opaque and live until revoked. Both are stored only as hashes in
  SQLite, tied to the connection, user, client and resource.
- Disconnect, and the revoke endpoint, delete the connection: all its tokens
  stop working at once.
- One scope covers the three tools. Tokens are accepted only for the
  `/mcp` resource.
- Signing out of the web app does not touch connections.

### Tools

All tools run as the token's user, through that user's group sessions, and reuse
the code behind the REST routes (moved into shared functions where needed, not
copied).

**`list_groups`** (optional `query`)
- Returns the person's groups: id (DID), name, handle, whether it is connected,
  and for connected groups the members (handle and display name) and the group's
  usual currency.
- `query` filters by name or handle (case-insensitive), so "household" can be
  confirmed without listing everything.
- Groups that aren't connected are listed with a hint to connect them in
  Afterm.at. Without a personal session (signed out of the web app), only
  connected groups are listed.

**`add_expense`** (`group`, `title`, `amount`, optional `currency`, `paidBy`,
`participants`)
- `group` is a DID, a handle, or a name. A name that matches several groups, or
  none, is an error that lists the candidates, so the assistant asks the person.
- `amount` is a decimal string in major units ("10", "12.50"), parsed with the
  shared money rules for the currency.
- Defaults: currency is the group's usual one (as the web form picks it, EUR if
  the group has no expenses); the caller paid; split equally among all members.
- `participants` narrows the equal split; `paidBy` names another member. Both
  take handles or DIDs that must be members. The assistant does the fuzzy
  matching from `list_groups`' member list; the server only accepts exact
  members and otherwise answers with the member list.
- Duplicates: an identical expense (same person, group, title, amount, currency,
  payer and participants) added within about 2 minutes is not added again; the
  tool returns the existing one, marked as already added. The earlier one may
  have come from the web app. An `allowDuplicate` flag adds it anyway; the tool
  description tells the assistant to send it only after the person confirms a
  second one. The check lives in the MCP tool only: the web route keeps today's
  behaviour. *(Builder's call, settled in review.)*
- Writes the caller's history entry like the web route does (bounded wait, never
  failing the add). Without a personal session (signed out of the web app, or
  it expired) no entry is written: the expense shows as pending in the existing
  confirm flow next time they open Afterm.at, and the tool's answer says so in a
  short note. *(Decided by Nico.)*
- Returns the expense, the people it was split among, and the caller's new
  balance in that group per currency, with both raw and formatted amounts.

**`get_balance`** (`group`)
- Same group lookup as `add_expense`.
- Returns the caller's net balance per currency (negative means they owe), and
  the suggested transfers involving them (who they pay or who pays them).

### Errors the assistant can act on

- Group not found or ambiguous: candidates listed.
- Group not connected, or its group session expired: "Open Afterm.at and connect
  <group>" with a link to the group.
- No longer a member: said plainly.
- Validation errors from the shared rules (bad amount, unknown currency,
  participant not a member): returned as tool errors with the field and message.
- Invalid or expired token: HTTP 401 with the resource metadata challenge, so the
  client refreshes or reconnects.

### Settings

A "Connected assistants" section in Settings: client name (and domain for CIMD
clients), connected since, last used, and a Disconnect button. English and
Spanish strings.

### Routing

`deploy/web.Caddyfile` also sends `/mcp` and `/.well-known/oauth-*` to the
backend. The authorization server's endpoints live under `/oauth/` next to the
existing atproto callbacks, without clashing with them.

### Observability

- One log line per tool call: user DID, tool, group, outcome (ok, duplicate, or
  the error code). No titles or amounts in logs.
- One log line when a client registers, a connection is approved, refreshed
  after reuse detection, or revoked.

### Abuse and limits

- Registration is open (DCR is unauthenticated by design). Registrations never
  approved by anyone are pruned after a day, and there is a cap on pending ones.
- CIMD documents are fetched with a timeout and size limit, only over https, and
  cached.
- Pending authorization requests and codes expire within minutes and are single
  use.

## Left to the builder

- Endpoint paths under `/oauth/` and the exact metadata fields.
- Token lengths, access-token lifetime, the dedupe window's exact value, how
  dedupe finds the earlier expense (the ledger itself is preferred over new
  state).
- Table layout and the `user_version` migration.
- Where the shared expense code lives and how REST and MCP call it.
- Tool descriptions and output wording, as long as they steer the assistant to
  confirm the group with `list_groups` when unsure and to report the new balance.
- The approval page's look, within the existing SPA style.
