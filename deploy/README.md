# Deploying Afterm.at

One machine runs three things behind one Caddy:

```
                     ┌─ afterm.example.com ──── /api, /oauth, /jwks.json … → afterm-server:3000
Caddy (80/443) ──────┤                          everything else          → the SPA (/srv)
                     ├─ group.example.com ───── /xrpc, /oauth, /.well-known, /img → group-host:2600
                     │                          everything else                    → group-host-console:2601
                     └─ *.groups.example.com ── group handles                     → group-host:2600
```

- **afterm** (this folder): the backend and a Caddy image that serves the built SPA.
  The SPA calls `/api` and `/oauth` on its own origin, so both share one domain.
- **group-host**: the reference host, [bluesky-social/group-host](https://github.com/bluesky-social/group-host),
  run from its own compose file. Its two containers join the external docker
  network `group-host`, which this Caddy also joins.

Afterm.at doesn't need its own PDS: members sign in with their accounts
wherever they are (bsky.social, a self-hosted PDS…).

## 1. DNS

Point all three names at the machine (A/AAAA records):

- `afterm.example.com`
- `group.example.com`
- `*.groups.example.com` (wildcard: every group gets a handle under it)

Caddy gets each group handle's certificate the first time someone asks for it,
after checking with the host at `/tls/ask`, so it needs no DNS credentials.

## 2. The group host

Its published images are linux/amd64 only, so pick an x86 server (an ARM one
would run it under emulation, or build the image yourself). Follow its
[deploying guide](https://github.com/bluesky-social/group-host/blob/main/docs/deploying.md),
skipping its proxy section: this Caddy is the proxy.

```sh
docker network create group-host
docker pull ghcr.io/bluesky-social/group-host:<version>
docker tag ghcr.io/bluesky-social/group-host:<version> group-host:current
sudo install -d -o 1000 -g 1000 /var/lib/group-host
```

Put its `deploy/docker-compose.yml` somewhere on the machine with a `.env`
beside it, using the same domains as below:

```sh
GROUP_HOST_DOMAIN=group.example.com
GROUP_HOST_HANDLE_DOMAIN=.groups.example.com
GROUP_HOST_CRAWLERS=https://bsky.network
GROUP_HOST_ADMINS=did:plc:<yours>
```

Then `docker compose up -d` there.

**Who may create groups.** By default only host admins, founders, and people
with an invite code (`atgrp admin invite-code create --uses 5`) can found a group.
For an open app, set `GROUP_HOST_INVITE_REQUIRED=false`.

**Back up `/var/lib/group-host`**, `host-secrets.json` especially: it holds the
rotation keys for every group's `did:plc`, which can't be replaced if lost.

## 3. Afterm.at

Clone this repository on the machine (compose builds the images from it), then
from `deploy/`:

```sh
cp .env.example .env
node gen-key.ts >> .env      # appends COOKIE_SECRET and PRIVATE_KEY_JWK
```

Edit `.env` to set the three domains. Then:

```sh
sudo install -d -o 1000 -g 1000 /var/lib/afterm
docker compose up -d --build
```

| Variable | What it is |
| --- | --- |
| `APP_DOMAIN` | Afterm.at's domain; the backend's `PUBLIC_URL` and `WEB_URL` |
| `GROUP_HOST_DOMAIN` | the group host's domain; the backend's `GROUP_HOST_URL` |
| `GROUP_HOST_HANDLE_DOMAIN` | the host's handle domain, with its leading dot |
| `HANDLE_RESOLVER` | resolves handles to DIDs, e.g. `https://bsky.social` |
| `PLC_URL` | `https://plc.directory` |
| `AFTERM_DATA` | host folder for OAuth sessions, default `/var/lib/afterm` |
| `COOKIE_SECRET` | 32+ random characters, from `gen-key.ts` |
| `PRIVATE_KEY_JWK` | the OAuth client's ES256 key, from `gen-key.ts` |
| `GROUP_HOST_PROXY_NETWORK` | the shared docker network, default `group-host` |

Check it: `https://afterm.example.com/oauth-client-metadata.json` should show
the client, and `https://group.example.com/xrpc/com.atproto.server.describeServer`
the host.

## Operating it

- **Keep one backend running.** OAuth sessions are JSON files in `AFTERM_DATA`.
  Two backends over the same folder would overwrite each other's sessions.
- **Back up `AFTERM_DATA`.** If it's lost, everyone signs in again; ledgers are
  in the groups' repos, not here.
- **Keep `PRIVATE_KEY_JWK` stable.** Sessions are bound to the client that
  made them; after changing the key, expect people to have to sign in again.
- **Upgrade:** `git pull && docker compose up -d --build`.
- **Logs:** `docker compose logs -f server`.
- **The atproto packages are alpha builds** (Spaces beta). Run `docs/e2e.md`
  against this deployment before inviting people, and again after moving
  group-host or the atproto packages to a newer version.
