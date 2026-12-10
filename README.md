# Afterm.at

Share expenses with a group of friends, on top of
[Atmosphere Groups](https://www.atmospheregroups.org). Each group is a group
account, and groups, membership and invites stay on atproto. The ledger
(expenses, payments, revisions) lives in the backend's SQLite database. Each person can confirm expenses into a
private personal history on their own PDS, and add past ones in batches.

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
| `PLC_URL` | `https://plc.directory` |
| `HANDLE_RESOLVER` | none (an XRPC service that resolves handles, e.g. the PDS) |
| `COOKIE_SECRET` | required, 32+ chars |
| `PRIVATE_KEY_JWK` | required for https |
| `DATA_DIR` | `.data` (OAuth session state, `afterm.db` with the ledger, and `backups/`) |
| `GROUP_NAMESPACE` | `org.atgrp` (or `fyi.opensocial`) |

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
