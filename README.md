# Afterm.at

Share expenses with a group of friends, on top of
[Atmosphere Groups](https://www.atmospheregroups.org). Each group is a group
account, and groups, membership and invites stay on atproto. The ledger
(expenses, payments, revisions) lives in the backend's SQLite database. Each
person can confirm expenses into a private personal history on their own PDS,
and add past ones in batches.

```
apps/web        React SPA (Vite), talks only to the backend
apps/server     Node backend: OAuth sessions, REST API, storage adapter
packages/shared Money logic: currencies, splits, ledger revisions, balances, settlements
lexicons        at.afterm.* Lexicons (codegen: npm run lex)
```

## Run it

Needs Node 24+ (runs TypeScript directly) and a group host. v1 targets the
reference host, [bluesky-social/group-host](https://github.com/bluesky-social/group-host),
started locally with `just dev` (its own PDS, PLC directory and test accounts
`alice.test`, `bob.test`, `harbor.test`, password `password`).

Put the backend's settings in `.env` at the repo root (gitignored; the
server loads it on start). `just dev` picks new ports each run, so copy the
host, PDS and directory URLs it prints:

```sh
COOKIE_SECRET=<openssl rand -hex 32>
GROUP_HOST_URL=<The host>
PLC_URL=<The directory>
HANDLE_RESOLVER=<The PDS>
```

Then, in two terminals:

```sh
npm install
npm run dev:server        # http://127.0.0.1:3000
npm run dev:web           # http://127.0.0.1:5173
```

Over http the backend is atproto's loopback OAuth client. With an https
`PUBLIC_URL` it is a confidential client and needs `PRIVATE_KEY_JWK` (an ES256
private JWK); its metadata is at `/oauth-client-metadata.json`.

| Variable | Default |
| --- | --- |
| `PORT` | `3000` |
| `HOST` | `127.0.0.1` (`0.0.0.0` in a container) |
| `PUBLIC_URL` | `http://127.0.0.1:$PORT` |
| `WEB_URL` | `http://127.0.0.1:5173` |
| `GROUP_HOST_URL` | `http://localhost:2600` |
| `GROUP_CONSOLE_URL` | none (the group host's web console; groups on the host link to their page there) |
| `PLC_URL` | `https://plc.directory` |
| `HANDLE_RESOLVER` | none (an XRPC service that resolves handles, e.g. the PDS) |
| `DIRECTORY_URL` | none (a gin directory, to find people's groups on other hosts; empty turns it off) |
| `COOKIE_SECRET` | required, 32+ chars |
| `PRIVATE_KEY_JWK` | required for https |
| `DATA_DIR` | `.data` (OAuth session state, `afterm.db` with the ledger, and `backups/`) |
| `GROUP_NAMESPACE` | `org.atgrp` (or `fyi.opensocial`) |

## Assistants (MCP)

ChatGPT and claude.ai can work with your groups through an MCP endpoint. Add
the connector URL `https://afterm.at/mcp` as a custom connector. Step-by-step
instructions for users are at <https://afterm.at/assistants>, linked from the
landing page, the welcome screen and Settings. The assistant signs in
through the backend's OAuth server, and you approve it on the `/authorize`
page of the web app.

Three tools:

- `list_groups`: the groups you can use, with their ids and usual currency.
- `add_expense`: adds an expense. By default you paid, it is split equally
  among all members, and it uses the group's usual currency.
- `get_balance`: shows your balance in a group.

A repeat of the same expense within 2 minutes isn't added again: the assistant
gets back the existing expense as already added, and can add it anyway only
after you confirm you meant a second one.

A group must be connected in the web app first: open it in Afterm.at and
connect it once. `list_groups` only shows connected groups as ready. A group
that isn't connected is listed with a hint to connect it, and the other tools
answer "connect it first". While you are signed out of the web app, only
connected groups show up at all, and new history entries wait to be confirmed.

Revoke an assistant in Settings,
under "Connected assistants". Signing out of the web app does not disconnect
assistants.

In dev, use a local MCP client such as the MCP Inspector in proxy mode against
`http://127.0.0.1:3000/mcp`, with `WEB_URL` pointing at the dev web app (the
approval page is served there; the Vite dev server proxies only `/api` and
`/oauth`). claude.ai and ChatGPT need a public https URL, so they only work
against the deployed site.

## Deploy

`deploy/README.md`: Docker images, a Caddy in front, and the reference group
host on the same machine.

## Test

```sh
npm test          # vitest, all workspaces
npm run typecheck
```

`apps/server/src/storage/README.md` records what was checked about the group
host, and what still needs a live host. `docs/e2e.md` is the end-to-end check
to run against `just dev`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as
[SECURITY.md](SECURITY.md) explains.

## License

[AGPL-3.0-only](LICENSE). If you run a modified version for other people over a
network, you must offer them its source.
