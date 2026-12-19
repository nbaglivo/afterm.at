# Deploying Afterm.at

Afterm.at and its group host sit behind a reverse proxy the machine already
runs: a Caddy that holds ports 80/443, imports one file per site, and reaches
apps over a shared docker network (`edge` by default).

```
                 ┌─ afterm.example.com ──── afterm-web:80 ── /api, /oauth, /jwks.json … → afterm-server:3000
proxy Caddy ─────┤                                           everything else          → the SPA
(80/443, edge)   ├─ group.example.com ───── /xrpc, /oauth, /.well-known, /img → group-host:2600
                 │                          everything else                    → group-host-console:2601
                 └─ *.groups.example.com ── group handles                     → group-host:2600
```

- **afterm** (this folder): the backend, and a small Caddy that serves the SPA
  over plain http and sends the backend's paths on. The SPA calls `/api` and
  `/oauth` on its own origin, so both share one domain. Only the web container
  joins the proxy's network.
- **group-host**: the reference host, [bluesky-social/group-host](https://github.com/bluesky-social/group-host),
  run from its own compose file, joined to the same network.
- **`proxy/`**: the two site files to add to the proxy.

Afterm.at doesn't need its own PDS: members sign in with the accounts they
already have (bsky.social, a self-hosted PDS…).

## The proxy

If the machine has none, a minimal one in `/opt/caddy`:

```yaml
# /opt/caddy/compose.yml
name: caddy
services:
  caddy:
    image: caddy:2.10
    restart: unless-stopped
    ports: ["80:80", "443:443", "443:443/udp"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - ./sites:/etc/caddy/sites:ro
      - caddy-data:/data
      - caddy-config:/config
    networks: [edge]
networks:
  edge:
    external: true
volumes:
  caddy-data:
  caddy-config:
```

```
# /opt/caddy/Caddyfile
import sites/*.caddy
```

`docker network create edge`, then `docker compose up -d` in `/opt/caddy`.

## 1. DNS

Point three names at the machine (A and AAAA):

- `afterm.example.com`
- `group.example.com`
- `*.groups.example.com` (wildcard: every group gets a handle under it)

Keep the host's domain and its handle domain apart (`group.` and `groups.`), so
no group handle can name the host itself.

## 2. The group host

Its published images are linux/amd64 only, so pick an x86 server (an ARM one
would run it under emulation, or build the image yourself). Follow its
[deploying guide](https://github.com/bluesky-social/group-host/blob/main/docs/deploying.md),
skipping its proxy section:

```sh
docker pull ghcr.io/bluesky-social/group-host:<version>
docker tag ghcr.io/bluesky-social/group-host:<version> group-host:current
sudo install -d -o 1000 -g 1000 /var/lib/group-host
```

Put its `deploy/docker-compose.yml` in a folder of its own (e.g. `/opt/group-host`)
with a `.env` beside it:

```sh
GROUP_HOST_DOMAIN=group.example.com
GROUP_HOST_HANDLE_DOMAIN=.groups.example.com
GROUP_HOST_CRAWLERS=https://bsky.network
GROUP_HOST_ADMINS=did:plc:<yours>
GROUP_HOST_PROXY_NETWORK=edge
```

Then `docker compose up -d` there. On `edge` the host answers as `group-host`
and the console as `group-host-console`.

**Who may create groups.** By default only host admins, founders, and people
with an invite code (`atgrp admin invite-code create --uses 5`). For an open
app, set `GROUP_HOST_INVITE_REQUIRED=false`.

**Back up `/var/lib/group-host`**, `host-secrets.json` especially: it holds the
rotation keys for every group's `did:plc`, which can't be replaced if lost.

## 3. Afterm.at

**Images.** `.github/workflows/images.yml` tests every push to `main`, then
builds `ghcr.io/nbaglivo/aftermath-server` and `ghcr.io/nbaglivo/aftermath-web`
for linux/amd64, tagged with the commit sha and `latest`. The repository is
private, so are the images: log the server in once with a classic token that
has only `read:packages`:

```sh
echo <token> | docker login ghcr.io -u nbaglivo --password-stdin
```

To build them yourself instead: `docker buildx build -f deploy/Dockerfile
--target server --platform linux/amd64 -t ghcr.io/nbaglivo/aftermath-server .`
(and `--target web`) from the repository root.

**The server needs no checkout**, only `compose.yml` and a `.env` in a folder
such as `/opt/afterm`. Make the secrets on your own machine and paste them in:

```sh
cp .env.example .env
node gen-key.ts >> .env      # appends COOKIE_SECRET and PRIVATE_KEY_JWK
```

Set the two domains in `.env`, then on the server:

```sh
sudo install -d -o 1000 -g 1000 /var/lib/afterm
docker compose pull && docker compose up -d
```

| Variable | What it is |
| --- | --- |
| `APP_DOMAIN` | Afterm.at's domain; the backend's `PUBLIC_URL` and `WEB_URL` |
| `GROUP_HOST_DOMAIN` | the group host's domain; the backend's `GROUP_HOST_URL` |
| `GROUP_CONSOLE_URL` | optional: the group host's console, e.g. `https://group.example.com`; group settings link there |
| `DIRECTORY_URL` | optional: a gin directory, e.g. `https://directory.nbaglivo.dev`, used to find people's groups on other hosts; clearing it turns the feature off |
| `HANDLE_RESOLVER` | resolves handles to DIDs, e.g. `https://bsky.social` |
| `PLC_URL` | `https://plc.directory` |
| `AFTERM_DATA` | host folder for OAuth sessions, default `/var/lib/afterm` |
| `COOKIE_SECRET` | 32+ random characters, from `gen-key.ts` |
| `PRIVATE_KEY_JWK` | the OAuth client's ES256 key, from `gen-key.ts` |
| `PROXY_NETWORK` | the proxy's docker network, default `edge` |
| `AFTERM_TAG` | the image tag to run, default `latest`; a commit sha pins one |

## 4. Add the sites to the proxy

Copy `proxy/afterm.caddy` and `proxy/group-host.caddy` into the proxy's
`sites/`, replacing the `example.com` names with yours. The handle block gets
each group's certificate the first time someone asks for it, after asking the
host whether that group exists, so the proxy needs no DNS credentials. That
check is a global option, so add it at the top of the proxy's main Caddyfile,
before the import. The same block sets the default logger, which Caddy uses for
its error logs: the site files only filter their own access logs, and an error
line would otherwise keep the full request URI, query string included.

```
{
	log default {
		output stderr
		format filter {
			wrap json
			fields {
				request>uri regexp \?.*$ ""
				request>headers>Cookie delete
				request>headers>Authorization delete
				request>headers>Referer delete
			}
		}
	}
	on_demand_tls {
		ask http://group-host:2600/tls/ask
	}
}

import sites/*.caddy
```

Reload: `docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile`
in the proxy's folder.

Check it: `https://afterm.example.com/oauth-client-metadata.json` should show
the client, and `https://group.example.com/xrpc/com.atproto.server.describeServer`
the host.

## Telemetry (optional)

Off by default: the server exports traces, metrics and logs only when
`OTEL_EXPORTER_OTLP_ENDPOINT` is set. To turn it on, in `.env`:

```sh
OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-agent:4318
COMPOSE_FILE=compose.yml:compose.telemetry.yml
```

Instead of `COMPOSE_FILE` you can pass both with `-f compose.yml -f compose.telemetry.yml`.
`compose.telemetry.yml` joins the server to the external docker network `otel`
(`OTEL_NETWORK` to rename it) and sends the server's and web's container logs to
journald, so it needs a systemd host. The `otel` network and the agent that
listens on it come from the shared infrastructure setup, not from this folder.

The example site files in `proxy/` write JSON access logs to stdout with the
`Cookie`, `Authorization` and `Referer` request headers and the `Location` response header removed. The logged URI keeps the
path but not the query string, which carries the OAuth `code` and `state`.

The `otel` network must exist before you use the override
(`docker network create otel`, or the shared infrastructure setup); compose
fails to start otherwise.

## Operating it

- **Keep one backend running.** OAuth sessions are JSON files in `AFTERM_DATA`,
  and the ledger is a SQLite file there. Two backends over the same folder
  would overwrite each other's sessions and fight over the database.
- **What's in `/var/lib/afterm`:** the OAuth session files, `afterm.db` (the
  ledger: every group's expenses, payments and revisions, plus the list of
  groups already carried over from their old space) and `backups/`. The server
  writes a snapshot, `backups/afterm-YYYY-MM-DD.db`, every day and keeps 14.
- **Back up `AFTERM_DATA`.** `afterm.db` is now the only copy of the ledgers.
  The daily snapshots in `backups/` are on the same disk, so they don't protect
  against losing the server. If the sessions are lost, everyone signs in again; if the database is lost,
  so are the expenses added since the upgrade.
- **Restore a snapshot:** stop the server (`docker compose stop server`), copy
  the snapshot over `afterm.db`, remove `afterm.db-wal` and `afterm.db-shm`,
  then `docker compose start server`.
- **Keep `PRIVATE_KEY_JWK` stable.** Sessions are bound to the client that
  made them; after changing the key, expect people to have to sign in again.
- **Upgrade:** `docker compose pull && docker compose up -d`. The proxy isn't touched.
- **Roll back:** set `AFTERM_TAG` to an earlier commit's sha, then `docker compose up -d`.
  Rolling back to an image from before the ledger moved into `afterm.db` isn't
  supported once the database has been used: the old backend reads and writes
  the ledger spaces and ignores `afterm.db`, so entries made during a rollback
  window won't show after upgrading again unless those groups' rows in
  `migrated_groups` are deleted. They then re-import; entries already copied are
  ignored, so nothing duplicates.
- **Unstick a group:** one created before this deploy whose ledger space was
  never created can be marked as having nothing to import. With the server
  stopped, run against `afterm.db`:
  `INSERT INTO migrated_groups (group_did, migrated_at) VALUES ('<did>', '<iso time>')`.
- **Logs:** `docker compose logs -f server`.
- **The atproto packages are alpha builds** (Spaces beta). Run `docs/e2e.md`
  against this deployment before inviting people, and again after moving
  group-host or the atproto packages to a newer version.
