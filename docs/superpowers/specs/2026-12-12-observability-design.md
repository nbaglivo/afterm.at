# Observability for Afterm.at and the group host — design

Date: 2026-12-12

## Intent

Nico wants to see what Afterm.at and the group host are doing in production:
errors (including app-level failures that still return 200, and crashes),
response times, and SLOs on top of them. He wants to ask agents about it
instead of clicking through dashboards. He also wants hands-on experience with
the stack bigger companies run in production, so the choice favours the
industry-standard open-source stack over the leanest possible one.

## Goals

- Every server request traced: route, status, duration, user DID, and the
  outgoing calls it made (group host, PDSes, Bluesky profile service).
- App-level errors visible with message and stack, linked to the request that
  raised them, even when the response was a 200 (e.g. a failed history write).
- Crashes visible: the process's last words and the container restart.
- Status and latency for both afterm.at and the group host, measured at the
  edge (Caddy), without touching group-host's code.
- group-host's own JSON logs searchable next to Afterm.at's.
- SLOs defined as code, with burn-rate rules, and 90 days of metrics behind
  them.
- Agents (Claude Code) can query metrics, logs and traces through one MCP
  server.

## Non-goals

- Push alerts (email, chat). The SLO rules exist and evaluate, but nothing
  notifies anyone yet. Next step.
- Browser instrumentation of the web app.
- Sentry-style error grouping/inbox. Errors are found through traces and logs.
  A Sentry-compatible tracker (Bugsink) can be added later beside the stack.
- Instrumenting group-host's code (it is upstream).
- High availability of the observability stack itself.

## Anti-goals

- Breaking the privacy policy (`apps/web/src/i18n/en.ts`, `privacy`): any
  telemetry containing expense descriptions, amounts, OAuth tokens, cookies or
  auth headers is a failure, however useful it would be.
- Starving the apps of memory: the app box is at ~500 MB available with swap
  in use; anything added there must be small.
- Paid or proprietary components.

## Constraints

- App box: `ubuntu-1gb-nbg1-1` (1 vCPU, 1 GB RAM, Docker compose projects
  under `/opt/<name>`, one Caddy at `/opt/caddy` holding 80/443). Server is
  Node 24 running `.ts` directly (`node src/index.ts`), Hono on
  `@hono/node-server`, images built by CI into private ghcr.
- group-host logs JSON to journald (its compose file's `x-logging`). It has no
  `/metrics` endpoint (checked: 404).
- Caddy currently has access logs and metrics off.
- Privacy policy promises, which this design must keep:
  - server logs are kept **14 days**;
  - logs never include what an expense was for, amounts or access tokens;
  - the web server may record IP addresses and pages requested;
  - no analytics or tracking scripts;
  - hosting is Hetzner in Nuremberg, Germany.
- Everything open source and free to self-host. Licences: OpenTelemetry,
  Prometheus, Pyrra/Sloth, mcp-grafana are Apache 2.0; Grafana, Loki, Tempo are
  AGPLv3, run unmodified.

## Approaches

- **A. VictoriaMetrics + VictoriaLogs + Bugsink.** Leanest, real error
  grouping, official MCP servers. Rejected: less common in industry, so less
  transferable experience, and not OpenTelemetry-native.
- **B. OpenTelemetry → Prometheus, Loki, Tempo → Grafana, SLOs with
  Pyrra/Sloth, `mcp-grafana`.** The most common open-source production stack;
  OTel is the vendor-neutral standard. Costs more RAM (needs its own box) and
  has no error grouping. **Chosen.**
- **C. SigNoz (OTel-native, ClickHouse).** One tool with an exceptions view and
  an MCP server. Rejected: needs ~8 GB, weaker SLOs, less widespread than B.

## Design

### Two products, one platform

Afterm.at and the group host are two products. Nico runs both for now. The
observability stack is **shared infrastructure** both products use, not part
of either one. Decided: labels and folders on one stack (no tenants, no
second stack).

- **Repo:** the shared parts (obs box, app-box agent, live Caddy config,
  SLOs, dashboards, deploy script, Collector CI test) live in a new private
  repo `~/devel/infra` (GitHub `nbaglivo/infra` once Nico creates it). The
  aftermath repo keeps only Afterm.at's own instrumentation, its compose
  changes, and its privacy policy.
- **Product label:** every signal carries `service.namespace` = `afterm` or
  `group-host` (set by the server's SDK for Afterm.at, and by the agent
  Collector for container logs). Caddy edge metrics are told apart by `host`.
- **Per product:** one Grafana folder (`Afterm.at`, `Group host`), its own
  dashboard and its own SLOs.
- **Dependency view:** Afterm.at's dashboard shows its calls to the group host
  (error rate and latency of outgoing requests to `group.nbaglivo.dev`, from
  the undici client metrics), the way one product watches another's API.
- **Cross-product questions** stay one query, since both live in one stack.
- **Group host privacy:** the group host serves users of other apps, so
  Afterm.at's privacy policy doesn't cover its logs. A short static page at
  `https://group.nbaglivo.dev/privacy` says what its logs record (DIDs, IP
  addresses, requests), that they are kept 14 days, who runs it, and a
  contact. Caddy serves it from the infra repo. group-host's
  `PRIVACY_POLICY_URL` setting points the console at it.

### Topology

> **Changed 2026-12-13: one box.** Nico chose to resize the app box in
> place to a Hetzner CPX22 (2 vCPU, ~4 GB) and run the obs stack beside
> the apps, instead of a separate obs box and private network. The
> agent/gateway split stays. The agent reaches the gateway by name on the
> docker `otel` network, and nothing in the obs stack publishes a host
> port. Grafana is served by the existing edge Caddy (`grafana.nbaglivo.dev`
> → <server-ip>). Each obs container has a memory cap (about 2.4 GB in
> total), so a heavy query can only hurt the obs stack itself.
> Trade-off accepted: monitoring goes down with the box. The two-box
> layout below is the path if the box is outgrown.

```
app box (nbg1, existing)                       obs box (nbg1, new, 4 GB)
┌──────────────────────────────┐   Hetzner     ┌───────────────────────────────┐
│ afterm-server ──OTLP─────────┼── private ───▶│ OTel Collector (gateway)      │
│ caddy  (/metrics, JSON logs) │   network     │   ├─▶ Prometheus  (metrics)   │
│ group-host (journald JSON)   │               │   ├─▶ Loki        (logs)      │
│ OTel Collector (agent, small)┼──────────────▶│   └─▶ Tempo       (traces)    │
│   scrapes caddy, reads logs  │               │ Grafana ◀── Caddy (HTTPS) ◀───┼── you / mcp-grafana
└──────────────────────────────┘               │ Pyrra or Sloth → Prometheus   │
                                               │   rules                       │
                                               └───────────────────────────────┘
```

- **Obs box:** new Hetzner Cloud server in **nbg1**, 4 GB RAM (CX23 class or
  current equivalent), Ubuntu + Docker compose, same conventions as the app
  box (`/opt/<name>`, its own Caddy holding 80/443 for Grafana only).
- **Private network:** a Hetzner Cloud Network joining both boxes. All
  ingest (OTLP, scraped metrics, logs) travels over it. Collector, Prometheus,
  Loki and Tempo listen only on the private interface or the docker network;
  ufw on the obs box allows from the internet only SSH and 80/443.
- **Grafana:** public at `grafana.nbaglivo.dev` (Cloudflare DNS, A record, DNS
  only / grey cloud, like the other sites), HTTPS via the obs box's Caddy,
  Grafana login for Nico, anonymous access and sign-up off. The only public
  entry to the data.

### Collection

- **afterm-server:** OpenTelemetry Node SDK, exporting OTLP to the gateway
  Collector over the private network.
  - Traces: incoming HTTP (Hono), outgoing `fetch`/http (group host, PDSes,
    profile service), with span names using route templates
    (`GET /api/groups/:group`, not raw paths). MCP tool calls get a span per
    tool with `tool` and `outcome` attributes (mirroring today's
    `mcp tool=… outcome=…` log line).
  - Exceptions recorded on the active span (`recordException`, status
    ERROR) wherever the code today catches and `console.warn`/`console.error`s
    an unexpected failure (e.g. history writes, read-backs, backups,
    `app.onError`), so 200-with-a-failure-inside is visible on the trace.
  - Logs: structured (JSON) with trace and span ids, replacing the ad-hoc
    `console.*` strings; same events, now with fields. Levels: info for
    events, warn for degraded, error for failures.
  - Metrics: the standard HTTP server duration histogram (by route template,
    method, status class) plus a few app counters worth having (e.g. MCP tool
    calls by outcome, history write failures). No DIDs or other per-user
    values as metric labels.
  - User DID set as a span attribute (and log field) once the session is
    known.
  - Crashes: handlers for `uncaughtException`/`unhandledRejection` log the
    error at fatal level and flush the SDK before exit; whatever reaches
    stdout is also collected from the container log (below), so a crash the
    SDK misses still shows up. Container restarts are visible from the agent
    Collector (docker stats / container log restarts).
- **Agent Collector on the app box:** a small OTel Collector (contrib
  distribution) container, memory-limited (target ≤ 80 MB), which:
  - scrapes Caddy's Prometheus metrics (per-host request counts, durations,
    status) and forwards them;
  - reads Caddy's JSON access logs, group-host's JSON logs from journald, and
    the afterm containers' stdout, and forwards them as logs;
  - forwards to the gateway over the private network.
- **Caddy (app box):** turn on per-host metrics and JSON access logs for
  `afterm.at` and the group-host sites. Access logs keep IP and path (allowed
  by the policy) and drop request headers such as `Cookie` and
  `Authorization`.

### Privacy

- **Recorded:** route templates, method, status, duration, error messages and
  stacks, user DID, group URIs, MCP tool names and outcomes, client IDs, IP
  and path in edge access logs.
- **Never recorded:** OAuth tokens, cookies, `Authorization` and other auth
  headers, request or response bodies, expense descriptions, amounts.
- **Two layers:**
  - in code: no bodies captured by instrumentation; error messages that could
    echo user input (e.g. validation errors carrying the submitted
    description) are reduced to their kind before logging or recording;
  - in the gateway Collector: attribute processors delete header and body
    attributes and a redaction rule masks anything token-shaped, as a safety
    net.
- **Tests** (*designer's call*: both run in CI, neither touches production):
  - code layer: a vitest test with in-memory OTel exporters sends a request
    carrying a known marker string as the expense description through a path
    that fails, and asserts the marker appears in no exported span, log or
    metric; it runs in the existing `npm test` step, so it gates image builds;
  - Collector layer: a CI job runs the gateway Collector config
    (otelcol-contrib in docker) with a file exporter, feeds it synthetic
    telemetry containing headers, bodies and token-shaped strings, and asserts
    they come out deleted or masked.
- **Retention:** Loki and Tempo **14 days** (matches the policy). Prometheus
  **90 days** (metrics carry no personal data).
- **Policy copy edit:** in English and Spanish, "Our server is in Nuremberg"
  becomes plural ("Our servers are in Nuremberg, Germany"), and the "Server
  logs" paragraph mentions that technical records (logs and request traces)
  are kept on our own servers for 14 days. Bump "Last updated".

### SLOs

- Defined as code with **Pyrra or Sloth**, producing Prometheus recording and
  burn-rate alert rules, filed per product. Initial SLOs:
  - afterm.at availability: share of requests not 5xx, 30-day window, from
    the edge Caddy's metrics (covers what users see);
  - group host availability: share of requests not 5xx, 30-day window, from
    the edge Caddy's metrics;
  - afterm.at API latency: share of `/api` requests under a threshold, from
    the **server's own OTel HTTP duration histogram** (by route template).
    *Designer's call:* the edge Caddy's metrics carry no path label and
    afterm.at goes through one `reverse_proxy`, so `/api` can't be split out
    there; the server histogram misses time spent in Caddy, which is accepted.
- Targets start conservative (e.g. 99.5% availability) and get tuned after a
  couple of weeks of data.
- Burn-rate rules evaluate and show in Grafana; nothing notifies (non-goal).

### Agents

- `mcp-grafana` (Grafana's official MCP server) configured in Claude Code on
  Nico's laptop, pointing at `https://grafana.nbaglivo.dev` with a
  **read-only (Viewer) service-account token**. Through it agents query
  Prometheus (PromQL), Loki (LogQL) and Tempo (TraceQL), and read dashboards
  and SLO rules.
- The token lives in Nico's local MCP config, never in the repo.

### Repo layout and operations

- Observability config lives in the infra repo (see Two products, one
  platform): compose file for the obs box, Collector configs for agent and
  gateway, Prometheus/Loki/Tempo/Grafana config, SLO definitions, Grafana
  provisioning, the live edge Caddy config, and a README runbook.
  `deploy/proxy/` in the aftermath repo stays a generic example.
- **One-time outside steps are Nico's, by hand, from a runbook** in
  the infra repo's `README.md`: create the obs server (nbg1, 4 GB) and the
  Hetzner Cloud Network, attach both boxes to it, add the
  `grafana.nbaglivo.dev` A record in Cloudflare (DNS only), and create the
  Grafana admin login and the Viewer service-account token. No hcloud or
  Cloudflare API automation. Everything else the builder does over ssh.
- **Deploying config:** the infra repo's `deploy.sh`, run locally,
  rsyncs the config to `/opt/...` on each box over ssh and restarts only the
  services whose config changed (in the spirit of warmhole's `deploy.sh`:
  never the apps, never the app box's proxy except a Caddy config reload). No
  CI deploy, no repo checkout on the servers, no secrets in GitHub. Secrets
  (e.g. Grafana admin password) live in a `.env` on the box, not in the repo.
- The agent Collector joins the app box as its own compose project
  (`/opt/otel-agent`), so it can be restarted without touching the apps.
- Grafana datasources and one dashboard per product folder (requests, errors, latency,
  recent errors; Afterm.at's adds the group host dependency) are provisioned from files.
- Infra notes (`~/.claude/rules/infrastructure.md`) updated with the new box,
  the private network and the new compose projects.

## Next steps (out of scope now)

- Push alerts from Grafana alerting (burn-rate and new-crash).
- Error grouping with a Sentry-compatible tracker (Bugsink) if finding errors
  through traces proves clumsy.
- Uptime check from outside both boxes.
- Backups of Grafana's own state, if dashboards stop being file-provisioned.

## Left to the builder

- Exact image versions and resource limits per container.
- Tempo/Loki storage layout (local filesystem is fine).
- How the agent Collector reads journald (contrib image lacks `journalctl`:
  custom image, or switching group-host to the json-file driver via
  `docker-compose.override.yml`) — whichever keeps group-host's logs
  surviving container recreation.
- Whether the OTel SDK is loaded via `--import` in the server's start command
  or from the top of `src/index.ts`, given the server runs `.ts` directly.
- Pyrra vs Sloth.
- Exact latency SLO threshold, after looking at the first data.
