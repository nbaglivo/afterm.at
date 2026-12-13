# Observability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Traces, metrics, structured logs and SLOs for Afterm.at and the group host, sent with OpenTelemetry to a self-hosted Prometheus/Loki/Tempo/Grafana stack on a new box, queryable by agents through `mcp-grafana`.

**Architecture:** The server is instrumented with the OTel Node SDK (`@hono/otel` for incoming requests, undici instrumentation for outgoing `fetch`) and writes structured JSON logs to stdout. On the app box a small agent Collector receives OTLP from the server, scrapes Caddy's metrics and reads container logs from journald, then forwards everything over a Hetzner private network to a gateway Collector on the obs box. The gateway scrubs sensitive attributes and fans out over OTLP to Prometheus, Loki and Tempo, and Grafana sits in front of them. SLOs are Sloth specs compiled to Prometheus rules.

**Tech Stack:** Node 24, Hono, `@opentelemetry/*` JS SDK, `@hono/otel` 1.4.x, OpenTelemetry Collector (contrib), Prometheus 3, Loki 3, Tempo 2, Grafana 12, Sloth, Caddy 2, Docker compose, vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-observability-design.md`

**Two repos:** Part A (Tasks 1–7) is in this repo: Afterm.at's own instrumentation, privacy copy and compose wiring. Part B (Tasks 8–13) is in a new infra repo, `~/devel/infra`: the shared platform both products (Afterm.at and the group host) use. Every signal carries `service.namespace` = `afterm` or `group-host`, and each product gets its own Grafana folder, dashboard and SLOs.

## Global Constraints

- Never record: OAuth tokens, cookies, `Authorization` or other auth headers, request or response bodies, expense descriptions, amounts.
- Recorded: route templates, method, status, duration, error messages and stacks (redacted), user DID, group URIs, MCP tool names and outcomes, client IDs, IP and path in edge access logs.
- No DIDs or other per-user values as metric labels.
- Retention: Loki **14 days** (`336h`), Tempo **14 days** (`336h`), Prometheus **90 days** (`90d`).
- No browser instrumentation of the web app.
- Telemetry is off unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set: local dev and tests send nothing.
- Two products, one stack: every signal carries `service.namespace` = `afterm` or `group-host`. Each product has its own Grafana folder, dashboard and SLOs. No tenants.
- Obs box: Hetzner **nbg1**, 4 GB. All ingest travels over the Hetzner Cloud Network. Only SSH and 80/443 face the internet. Ports Docker publishes bind to the private IP, because Docker-published ports bypass ufw.
- Grafana is public at `grafana.nbaglivo.dev` behind Caddy and HTTPS, with anonymous access and sign-up off. Agents use a **Viewer** service-account token.
- The agent Collector on the app box is memory-limited to **≤ 80 MB**.
- Deploys run through the infra repo's `deploy.sh` from the laptop. They never restart the apps and never recreate the app box's Caddy, except the one-time recreate in Task 13. Secrets live in `.env` on the boxes, never in the repo.
- Everything is open source and unmodified. Config files carry no comments (user rule). That applies to JSON, and YAML too wherever it's practical.
- Commit after each task with conventional commits, lowercase. Never push.
- When an OTel, Hono, Collector, Loki, Tempo, Grafana, Sloth or Caddy API is uncertain, check current docs (Context7 if available) before writing it.

## Review Focus

1. **OAuth query strings:** `/oauth/*` callbacks carry `code` and `state` in the query string, and `@hono/otel` puts the full URL with query in `url.full` by default. Expect no query string on any incoming or outgoing span. → Task 2 test `strips query strings from url.full`, Task 5 marker test over the OAuth callback.
2. **Errors that echo the expense back:** an error from the group host or ledger whose message contains the submitted description or amount (e.g. a validation message that quotes the record). Expect the message to be logged and recorded with those values replaced by `[redacted]`. → Task 5 `marker never leaves the process`.
3. **Failures that still return 200:** a history write that fails, or a read-back that fails after a successful add. Expect the request span to carry an exception event and an `afterm.history.write.failures` increment while the response stays 200. → Task 3 test.
4. **A crash the SDK can't flush:** the OTLP endpoint is down when the process dies. Expect the fatal JSON line on stdout regardless, and exit within 3 s instead of hanging. → Task 4 test `exits even if flush hangs`.
5. **Obs box down or unreachable:** the server must keep serving with no added latency (batching exporters, no awaits on export in the request path), and the agent Collector must not grow past its memory limit. → Task 2 test `requests succeed when the exporter fails`, and `memory_limiter` in Task 10's agent config.

---

## File Structure

### Part A: aftermath repo

Server (`apps/server/src/telemetry/`, new, one concern per file):
- `redact.ts`: token masking, plus a request-scoped set of sensitive values (AsyncLocalStorage)
- `log.ts`: structured JSON logger with trace and span ids
- `errors.ts`: `reportError`, which logs the error and records it on the active span
- `metrics.ts`: the app's counters
- `sdk.ts`: SDK start/stop, configured from env
- `crash.ts`: handlers for uncaught exceptions and unhandled rejections
- `testing.test-util.ts`: in-memory exporters for tests
- Modified: `index.ts`, `routes/app.ts`, `mcp/server.ts`, `expenses/service.ts`, and every file with `console.*` (listed in Task 3)

Web: `apps/web/src/i18n/en.ts` and `es.ts` (privacy copy).

Aftermath deploy: `deploy/compose.yml`, `deploy/proxy/*.caddy` (generic examples), `deploy/README.md`.

Infra repo (`~/devel/infra`, new; the shared platform both products use):
- `obs/`: compose for the obs box (gateway Collector, Prometheus, Loki, Tempo, Grafana, Caddy) with each service's config, and `grafana/` (datasources, one dashboard folder per product)
- `agent/`: compose, Dockerfile and config for the agent Collector on the app box
- `caddy/`: the live edge Caddy config for the app box (Caddyfile, compose, sites) and `static/group-host/privacy.html`
- `slo/`: Sloth specs per product and the generated rules
- `test/`: Collector redaction test, `.github/workflows/collector.yml`
- `deploy.sh`, `README.md` (runbook)

---

## Part A: aftermath repo

### Task 1: Redaction, structured logs and error reporting

**Files:**
- Create: `apps/server/src/telemetry/redact.ts`, `log.ts`, `errors.ts`, `testing.test-util.ts`
- Test: `apps/server/src/telemetry/redact.test.ts`, `log.test.ts`, `errors.test.ts`
- Modify: `apps/server/package.json` (dependency `@opentelemetry/api`; devDependencies `@opentelemetry/sdk-trace-base`, `@opentelemetry/sdk-metrics`, `@opentelemetry/context-async-hooks`)

**Interfaces:**
- Produces:
  - `redact(text: string): string`: masks token-shaped strings (JWTs `eyJ…​.…​.…`, `Bearer <x>`, `DPoP <x>`, any run of 40 or more `[A-Za-z0-9_-]` characters not starting with `bafy`) as `[token]`, and replaces every value in the current sensitive set with `[redacted]`
  - `withSensitiveScope<T>(fn: () => T): T`: runs `fn` with a fresh, empty sensitive set
  - `markSensitive(...values: (string | number | undefined | null)[]): void`: adds the non-empty string forms of the values to the current set. Outside a scope it does nothing.
  - `type Logger = { info(event: string, fields?: Fields): void; warn(...); error(...); fatal(...) }`, where `Fields = Record<string, unknown>`
  - `createLogger(write?: (line: string) => void): Logger`. The default writes `line + '\n'` to `process.stdout`.
  - `log: Logger`, the default instance
  - Line shape: one JSON object per line: `{ time: ISO string, level: 'info'|'warn'|'error'|'fatal', event, ...fields, trace_id?, span_id? }`. Every string field value passes through `redact`. An `err` field (an `Error` or anything else) is serialized as `error: { kind, message, stack }`, with `kind` set to `err.name` or `typeof`, and `message` and `stack` redacted.
  - `reportError(event: string, err: unknown, fields?: Fields, level?: 'warn' | 'error'): void` (default `'error'`): logs `{ ...fields, err }` at that level. On the active span it calls `recordException` with the redacted message and stack, and sets status `ERROR` with a redacted message.
  - `testing.test-util.ts`: `setupTestTelemetry(): { spans(): ReadableSpan[]; metrics(): Promise<ResourceMetrics[]>; reset(): void }`. It registers a global tracer provider with an `InMemorySpanExporter` and a `SimpleSpanProcessor`, an `AsyncLocalStorageContextManager`, and a meter provider with an in-memory metric reader.

- [ ] **Step 1: Write failing tests**
  - `redact.test.ts`:
    - `masks jwts, bearer and dpop tokens`: `redact('auth Bearer abc.def.ghi and eyJhbGciOi.eyJzdWIi.sig')` contains no `abc.def.ghi` and no `eyJ`.
    - `keeps dids and short ids`: `redact('did:plc:aaaaaaaaaaaaaaaaaaaaaaaa at://did:plc:x/at.afterm.expense/3lbqz2abcde22')` is unchanged.
    - `masks sensitive values in scope`: inside `withSensitiveScope`, after `markSensitive('Dinner at Luigi', 4250)`, `redact('rejected {"title":"Dinner at Luigi","amount":4250}')` equals `'rejected {"title":"[redacted]","amount":[redacted]}'`.
    - `scopes don't leak`: a value marked in one scope isn't redacted in a second, concurrent scope (run both with `Promise.all`).
    - `outside a scope markSensitive is a no-op`.
  - `log.test.ts`:
    - `writes one json line with level and event`
    - `adds trace and span ids inside a span`: uses `setupTestTelemetry`.
    - `serializes err with kind, message, stack, redacted`
    - `redacts string fields`
  - `errors.test.ts`:
    - `records the exception on the active span and sets ERROR`: the span has one `exception` event, `status.code === SpanStatusCode.ERROR`, and the logged line has level `error`.
    - `warn level logs warn and still records`
    - `without an active span it only logs`

- [ ] **Step 2: Run** `npx vitest run apps/server/src/telemetry`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** `redact.ts`, `log.ts`, `errors.ts` and `testing.test-util.ts` to the interfaces above. Sensitive values are replaced longest first, so overlapping values redact fully.
- [ ] **Step 4: Run** `npx vitest run apps/server/src/telemetry`. Expected: PASS. Then `npm run typecheck`. Expected: clean.
- [ ] **Step 5: Commit** `feat: structured logging and redaction for telemetry`

### Task 2: OTel SDK and request tracing

**Files:**
- Create: `apps/server/src/telemetry/sdk.ts`
- Modify: `apps/server/src/index.ts` (start telemetry before anything else), `apps/server/src/routes/app.ts` (middleware), `apps/server/package.json` (`@opentelemetry/sdk-node`, `@opentelemetry/exporter-trace-otlp-http`, `@opentelemetry/exporter-metrics-otlp-http`, `@opentelemetry/sdk-metrics`, `@opentelemetry/instrumentation-undici`, `@opentelemetry/resources`, `@opentelemetry/semantic-conventions`, `@hono/otel`)
- Test: `apps/server/src/telemetry/sdk.test.ts`, `apps/server/src/routes/telemetry.test.ts`

**Interfaces:**
- Consumes: `withSensitiveScope` (Task 1), `setupTestTelemetry` (Task 1)
- Produces:
  - `startTelemetry(env: NodeJS.ProcessEnv): { shutdown(timeoutMs?: number): Promise<void> } | null`. It returns `null` when `OTEL_EXPORTER_OTLP_ENDPOINT` is unset. Otherwise it starts a `NodeSDK` with service name `OTEL_SERVICE_NAME` (default `afterm-server`) and resource attribute `service.namespace` = `afterm` (unless `OTEL_RESOURCE_ATTRIBUTES` sets it), the batch OTLP/HTTP trace exporter, a periodic OTLP/HTTP metric exporter (60 s interval), and `UndiciInstrumentation`. The undici `requestHook` sets `url.full` to origin plus path. No HTTP instrumentation: `@hono/otel` owns server spans.
  - `stripQuery(url: string): string`: origin plus path.
  - In `createApp`, as the first middleware: `httpInstrumentationMiddleware({ serviceName: 'afterm-server', getUrlFull: (c) => stripQuery(c.req.url) })`. Then a middleware that runs `next()` inside `withSensitiveScope`.
  - In the `/api/*` session middleware (`routes/app.ts`, around line 231), after `c.set('user', user)`: `trace.getActiveSpan()?.setAttribute('user.id', user)`. Do the same wherever MCP resolves the bearer user (Task 3 sets it on the tool span).

- [ ] **Step 1: Write failing tests** in `routes/telemetry.test.ts`, building the app the way `app.test.ts` does, with `setupTestTelemetry()`:
  - `names server spans by route template`: `GET /api/groups/<did>` as alice gives a span with `http.route === '/api/groups/:group'` (use the real route string from `app.ts`), and its name contains the template, not the DID.
  - `sets user.id on api spans`: the span has `user.id === alice`.
  - `strips query strings from url.full`: `GET /oauth/callback?code=SECRETCODE&state=S1` gives no attribute value on any span that contains `SECRETCODE` or `?`.
  - `records request duration by route`: the metrics contain `http.server.request.duration` with an `http.route` attribute.
  - `requests succeed when the exporter fails` (in `sdk.test.ts`): `startTelemetry({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:9' })` returns non-null, and `await shutdown(500)` resolves in under 1 s.
  - `is off without an endpoint`: `startTelemetry({})` is `null`.
  - `tags the product`: the SDK's resource has `service.namespace === 'afterm'` (expose the built resource from `sdk.ts` as `telemetryResource(env)` so the test can read it).
- [ ] **Step 2: Run** `npx vitest run apps/server/src/routes/telemetry.test.ts apps/server/src/telemetry/sdk.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `sdk.ts`, the middleware, and the `user.id` attribute. In `index.ts`, call `const telemetry = startTelemetry(process.env)` as the first statement after the imports, and on `SIGTERM` await `telemetry?.shutdown(5000)` before exiting.
- [ ] **Step 4: Run** the same tests, then `npm test` and `npm run typecheck`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat: trace requests with opentelemetry`

### Task 3: Errors and events through the logger, MCP spans, app counters

**Files:**
- Create: `apps/server/src/telemetry/metrics.ts`
- Modify (replace every `console.*`): `index.ts:58`, `profiles.ts:52`, `oauth/routes.ts:79,154,183`, `oauth/token.ts:98,114`, `expenses/service.ts:102,117,139,141`, `mcp/server.ts:98-102`, `storage/host.ts:174`, `storage/backup.ts:37`, `history/service.ts:148`, `routes/app.ts:117,121,225,440,571,574`
- Test: extend `apps/server/src/routes/telemetry.test.ts`, plus `apps/server/src/mcp/telemetry.test.ts`

**Interfaces:**
- Consumes: `log`, `reportError`, `markSensitive` (Task 1), `setupTestTelemetry`
- Produces:
  - `metrics.ts`:
    - `mcpToolCalls: Counter`, named `afterm.mcp.tool.calls`, attributes `tool` and `outcome`
    - `historyWriteFailures: Counter`, named `afterm.history.write.failures`, no attributes
    - Created lazily from `metrics.getMeter('afterm-server')`
  - Mapping rule:
    - Plain events (oauth register/approve/disconnect/revoke, past-history progress, startup) become `log.info(event, fields)`. Event names are kebab-case with a dotted prefix: `oauth.register`, `oauth.approve`, `oauth.disconnect`, `oauth.refresh-reuse`, `oauth.revoke`, `history.backfill`, `server.start`. Fields carry what the current string carries (`user`, `client`, `name`, counts).
    - Caught unexpected failures become `reportError(event, e, fields, 'warn' | 'error')`. Keep today's level: `console.warn` maps to `'warn'`, `console.error` to `'error'`.
    - `StorageError` in `onError` becomes `reportError('http.storage-error', err, { method, route, status }, 'warn')`. Anything else in `onError` becomes `reportError('http.unhandled', err, { method, route })`.
  - `expenses/service.ts`: at the start of `addExpense` and of every edit path, call `markSensitive(draft.title, draft.description, draft.amount, ...split amounts)`, using the real field names of `ExpenseDraft`. `recordHistory`'s catch also calls `historyWriteFailures.add(1)`.
  - `mcp/server.ts` `run()`: wrap in `tracer.startActiveSpan('mcp.tool ' + tool)` with attributes `mcp.tool`, `user.id`, and `mcp.outcome` (set at the end), plus `group` when known. Run the body inside `withSensitiveScope`. Replace the two log lines with `log.info('mcp.tool', { tool, user, group, outcome })`, and in the catch with `reportError('mcp.tool', e, { tool, user })` plus outcome `InternalError`. Add 1 to `mcpToolCalls` with `{ tool, outcome }`.

- [ ] **Step 1: Write failing tests**
  - `routes/telemetry.test.ts`, `history failure shows on the span while the response is 200`: make `MemoryHistory.record` throw. POST an expense as alice and expect status 200 (or the add route's current success status), one span event named `exception` on the request span, and `afterm.history.write.failures` equal to 1.
  - `routes/telemetry.test.ts`, `unhandled error logs http.unhandled at error level`: a route that throws a plain `Error` gives a captured log line with `event === 'http.unhandled'` and `level === 'error'`. Capture logs by spying on `process.stdout.write`.
  - `mcp/telemetry.test.ts`, `each tool call is a span with outcome`: following the existing MCP tests' setup, call `list_groups` and expect a span `mcp.tool list_groups` with `mcp.outcome` set and `user.id` equal to the token's user, and a counter point `{ tool: 'list_groups', outcome }`.
  - `no console calls left`: `grep -rn "console\." apps/server/src --include=*.ts | grep -v test` prints nothing. Run this as a verification step, not a vitest test.
- [ ] **Step 2: Run** `npx vitest run apps/server`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the mapping across the listed files.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck`, and the grep. Expected: all PASS, and the grep is empty.
- [ ] **Step 5: Commit** `feat: report server errors and events through telemetry`

### Task 4: Crash handlers

**Files:**
- Create: `apps/server/src/telemetry/crash.ts`
- Modify: `apps/server/src/index.ts` (install right after `startTelemetry`)
- Test: `apps/server/src/telemetry/crash.test.ts`

**Interfaces:**
- Consumes: `log`, `startTelemetry` result
- Produces: `installCrashHandlers(deps: { on(event: 'uncaughtException' | 'unhandledRejection', fn: (err: unknown) => void): void; log: Logger; flush: () => Promise<void>; exit: (code: number) => void; flushTimeoutMs?: number }): void`. `flushTimeoutMs` defaults to 2000. On either event it logs `fatal('process.crash', { err, origin })`, awaits `flush()` raced against the timeout, and then calls `exit(1)`. A second crash during the flush exits at once.

- [ ] **Step 1: Write failing tests**
  - `logs fatal and exits 1 after flush`
  - `exits even if flush hangs`: `flush` never resolves, and `flushTimeoutMs: 50` still leads to `exit(1)` within 200 ms.
  - `unhandled rejection is handled the same way`
- [ ] **Step 2: Run** `npx vitest run apps/server/src/telemetry/crash.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, and wire it in `index.ts` with `process.on`, `log`, `() => telemetry?.shutdown(2000) ?? Promise.resolve()` and `process.exit`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: log and flush telemetry on crash`

### Task 5: Privacy marker test

**Files:**
- Test: `apps/server/src/telemetry/privacy.test.ts`
- Modify: whatever server code the test proves leaky

**Interfaces:**
- Consumes: `createApp` with the fakes from `routes/fakes.test-util.ts`, `setupTestTelemetry`, the MCP test setup from Task 3

- [ ] **Step 1: Write the test** `marker never leaves the process`. Use `MARKER = 'zz-privacy-marker-7f3a'` and `AMOUNT = 987654`. Capture every stdout line plus all spans and metrics. Then run:
  1. POST an expense with description `MARKER`, title `MARKER`, amount `AMOUNT`, where the ledger write throws `new Error('rejected record ' + JSON.stringify(body))`
  2. the same body where the ledger succeeds and `MemoryHistory.record` throws with the same echo
  3. MCP `add_expense` with the same values where storage throws the echo
  4. `GET /oauth/callback?code=MARKER&state=MARKER`
  5. a request with header `cookie: afterm_session=MARKER` and `authorization: Bearer MARKER`

  Assert that `JSON.stringify` of all spans (name, attributes, events, status), all metric points, and all log lines contains neither `MARKER` nor `String(AMOUNT)`.
- [ ] **Step 2: Run** `npx vitest run apps/server/src/telemetry/privacy.test.ts`. If it fails, fix the leaking code path (add `markSensitive` or `stripQuery` where it's missing) until it passes. Don't weaken the assertions.
- [ ] **Step 3: Run** `npm test`. Expected: PASS.
- [ ] **Step 4: Commit** `test: prove telemetry never carries expense content or tokens`

### Task 6: Privacy policy copy

**Files:**
- Modify: `apps/web/src/i18n/en.ts` (privacy `updated`, line 457 paragraph, line 467), `apps/web/src/i18n/es.ts` (same keys, lines 453 and 462)
- Test: `apps/web/src/pages.test.tsx` (`privacy policy` describe, line 928)

Exact copy:
- en `updated`: `'Last updated 12 December 2026'`. es: the same date in the file's existing Spanish format.
- en Hetzner item: `', our hosting provider. Our servers are in Nuremberg, Germany.'`
- es Hetzner item: `', nuestro proveedor de hosting. Nuestros servidores están en Núremberg, Alemania.'`
- en server logs text: replace `Logs are kept for 14 days.` with `These technical records, including traces of how each request was handled, are kept on our own servers for 14 days.`
- es server logs text: replace `Los registros se guardan 14 días.` with `Estos registros técnicos, incluidos los rastros de cómo se atendió cada pedido, se guardan en nuestros propios servidores durante 14 días.`

- [ ] **Step 1: Write a failing test** `privacy policy mentions servers and traces`: render `/privacy` in en and es, and expect the English text to contain `Our servers are in Nuremberg` and `traces of how each request was handled`, and the Spanish text `Nuestros servidores están en Núremberg`.
- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Edit** the copy exactly as above.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `docs: privacy policy covers request traces and two servers`

### Task 7: Afterm.at compose wiring

**Files:**
- Modify: `deploy/compose.yml`, `deploy/proxy/afterm.caddy` and `deploy/proxy/group-host.caddy` (the generic examples), `deploy/README.md`

**Interfaces:**
- Produces:
  - `deploy/compose.yml` server:
    - env `OTEL_EXPORTER_OTLP_ENDPOINT=${OTEL_EXPORTER_OTLP_ENDPOINT:-}` (empty means telemetry off, so self-hosters without a Collector are unaffected)
    - env `OTEL_SERVICE_NAME=afterm-server` and `OTEL_RESOURCE_ATTRIBUTES=service.namespace=afterm`
    - joins the optional external network `${OTEL_NETWORK:-otel}`
  - Server and web use `logging: journald` with the same options as group-host's `x-logging`.
  - Example site files gain `log { output stdout format json }`, with `Cookie` and `Authorization` request headers removed from the logs.
  - `deploy/README.md` gets a short "Telemetry (optional)" section: set `OTEL_EXPORTER_OTLP_ENDPOINT` in `.env` and join the `otel` network. The live setup is in the infra repo.

- [ ] **Step 1: Edit the files.**
- [ ] **Step 2: Check** that `docker compose -f deploy/compose.yml config` parses, both with `OTEL_EXPORTER_OTLP_ENDPOINT` set and without it.
- [ ] **Step 3: Commit** `feat: optional telemetry wiring in the compose file`

---

## Part B: infra repo (`~/devel/infra`, new)

Every path below is relative to the infra repo. Task 8 creates it.

### Task 8: Infra repo and obs box stack

**Files:**
- Create the repo: `git init ~/devel/infra`, plus `README.md` and `.gitignore` (`.env`, `.claude/settings.local.json`, `.claude/.cc-writes/`).
- Create in `obs/`: `compose.yml`, `collector.yaml`, `prometheus.yml`, `loki.yaml`, `tempo.yaml`, `Caddyfile`, `.env.example`, `grafana/provisioning/datasources/datasources.yaml`, `grafana/provisioning/dashboards/dashboards.yaml`, `grafana/dashboards/afterm/overview.json`, `grafana/dashboards/group-host/overview.json`

**Interfaces:**
- Produces, used by Tasks 9–13:
  - The gateway Collector accepts OTLP gRPC `4317` and HTTP `4318`. Compose publishes them as `${PRIVATE_IP}:4317` and `${PRIVATE_IP}:4318` (`PRIVATE_IP` in `.env`).
  - Gateway pipelines:
    - traces → `otlp/tempo` (`tempo:4317`)
    - metrics → `otlphttp/prometheus` (`http://prometheus:9090/api/v1/otlp`)
    - logs → `otlphttp/loki` (`http://loki:3100/otlp`)
  - Every pipeline uses processors `memory_limiter`, `attributes/scrub`, `transform/scrub`, `redaction`, `batch`, in that order:
    - `attributes/scrub`: deletes keys matching `http\.request\.header\..*`, `http\.response\.header\..*`, `http\.request\.body.*`, `http\.response\.body.*`, `url\.query`
    - `transform/scrub`: on spans, sets `url.full` to itself with everything from `?` removed. On logs, replaces in the body `Bearer \S+`, `DPoP \S+` and JWT patterns with `[token]`.
    - `redaction`: `allow_all_keys: true`, `blocked_values` for JWT and bearer patterns
  - Prometheus: `--web.enable-otlp-receiver`, `--web.enable-lifecycle`, `--storage.tsdb.retention.time=90d`, `otlp.promote_resource_attributes: [service.namespace]`, and `rule_files: [/etc/prometheus/rules/*.yml]` mounted from `../slo/rules`.
  - Loki: single binary, filesystem storage, `limits_config.retention_period: 336h`, compactor `retention_enabled: true`, `allow_structured_metadata: true`. `service.namespace` is an index label (Loki's OTLP default).
  - Tempo: local storage, `compactor.compaction.block_retention: 336h`, OTLP gRPC receiver, and a metrics generator off.
  - Grafana:
    - `GF_AUTH_ANONYMOUS_ENABLED=false`, `GF_USERS_ALLOW_SIGN_UP=false`, `GF_SERVER_ROOT_URL=https://grafana.nbaglivo.dev`, admin password from `.env`
    - Provisioned datasources with fixed uids `prometheus`, `loki`, `tempo`. Tempo is linked to Loki by trace id. Loki has a derived field `trace_id` linking to Tempo.
    - The dashboard provider uses `foldersFromFilesStructure: true`, so `dashboards/afterm/` becomes folder **Afterm.at** and `dashboards/group-host/` becomes folder **Group host** (folder titles set through each folder's provider entry).
  - Caddy serves `grafana.nbaglivo.dev`, reverse-proxied to `grafana:3000`. It is the only service publishing public ports (80, 443).
  - `afterm/overview.json` (uid `afterm-overview`) has these panels:
    - requests/s and 5xx ratio for `host="afterm.at"` (Caddy)
    - p50/p95 latency by route (`http_server_request_duration_seconds`, `service_namespace="afterm"`)
    - MCP tool calls by outcome
    - history write failures
    - **group host dependency:** error ratio and p95 of `http_client_request_duration_seconds` where `server_address="group.nbaglivo.dev"`
    - server starts: the LogQL count of `event="server.start"`, which shows restarts
    - recent error logs: `{service_namespace="afterm"}` with `level=~"error|fatal"`
  - `group-host/overview.json` (uid `group-host-overview`) has these panels:
    - requests/s, 5xx ratio and p95 for `host=~"group.nbaglivo.dev|.*\\.groups\\.nbaglivo\\.dev"` (Caddy)
    - log volume by level
    - recent error logs: `{service_namespace="group-host"}`

- [ ] **Step 1: Create the repo and write the files.** Commit `chore: start infra repo`, then continue.
- [ ] **Step 2: Local smoke test:** set `PRIVATE_IP=127.0.0.1` and run `docker compose -f obs/compose.yml up -d`. Then `docker run --rm --network host ghcr.io/open-telemetry/opentelemetry-collector-contrib/telemetrygen:latest traces --otlp-insecure --otlp-endpoint 127.0.0.1:4317 --traces 5 --otlp-attributes 'service.namespace="afterm"'`, and the same for `metrics` and `logs`.
- [ ] **Step 3: Verify** through the backends' APIs, from inside the compose network:
  - Tempo `GET /api/search?limit=5` returns traces.
  - Prometheus `GET /api/v1/query?query=gen` has results, with a `service_namespace="afterm"` label.
  - Loki `GET /loki/api/v1/query_range?query={service_namespace="afterm"}` has lines.
  - Grafana `GET /api/health` returns ok, `GET /api/datasources` lists the 3 uids, and `GET /api/folders` lists `Afterm.at` and `Group host`.
- [ ] **Step 4: Tear down** with `docker compose -f obs/compose.yml down -v`.
- [ ] **Step 5: Commit** `feat: observability stack for the obs box`

### Task 9: Collector redaction test

**Files:**
- Create: `test/collector-redaction.sh`, `test/payload.json`, `test/collector.test.yaml`, `.github/workflows/collector.yml` (on push and pull request, runs the script)

**Interfaces:**
- Consumes: the gateway processors in `obs/collector.yaml` (Task 8)
- Produces: `collector-redaction.sh`:
  1. runs otelcol-contrib, at the same image tag as the gateway, with `collector.test.yaml`. That file has the OTLP HTTP receiver, the **processors section copied by the script from `obs/collector.yaml`** (with `yq`, so the two can't drift), and a `file` exporter writing to a mounted dir
  2. POSTs `payload.json` to `/v1/traces` and `/v1/logs`
  3. waits for the output and checks it
  4. exits non-zero if any check fails

- [ ] **Step 1: Write the payload.** Use a span with attributes `http.request.header.authorization: ["Bearer eyJa.eyJb.sig"]`, `http.request.header.cookie`, `http.request.body: "x"`, `url.full: "https://afterm.at/oauth/callback?code=SECRET"`, and a log whose body contains `Bearer abc123`.
- [ ] **Step 2: Write the script.** Run `bash test/collector-redaction.sh`. Expected:
  - PASS, with the output free of `eyJa`, `SECRET`, `abc123`, `http.request.header` and `http.request.body`
  - `url.full == "https://afterm.at/oauth/callback"`
- [ ] **Step 3: Check that the test can fail.** Temporarily remove `attributes/scrub` from `obs/collector.yaml` and run the script. Expected: FAIL. Restore it.
- [ ] **Step 4: Add the workflow** (ubuntu-latest, docker available, `yq` preinstalled). It runs once Nico puts the repo on GitHub. Until then the script is run locally before every `deploy.sh obs`, and Task 13's `deploy.sh` enforces that.
- [ ] **Step 5: Commit** `ci: test the gateway collector's scrubbing`

### Task 10: App box agent Collector and live edge Caddy config

**Files:**
- Create in `agent/`: `Dockerfile`, `compose.yml`, `collector.yaml`, `.env.example`
- Create in `caddy/`: `Caddyfile`, `compose.yml`, and `sites/afterm.caddy`, `sites/group-host.caddy`, `sites/warmhole.caddy`. These start as copies of the live files in `/opt/caddy` (fetch them over ssh with `scp`, read-only), then get the changes below.

**Interfaces:**
- Consumes: gateway OTLP at `${OBS_PRIVATE_IP}:4318` (Task 8)
- Produces:
  - Docker network `otel` (external, created by the runbook). The agent has alias `otel-agent` on it and also joins `edge`, so it can scrape `caddy:9180`.
  - `Dockerfile`: `FROM debian:bookworm-slim`. Installs `systemd` (for `journalctl`) and the `otelcol-contrib` `.deb` at the gateway's pinned version.
  - Agent `collector.yaml`:
    - receivers:
      - `otlp` (HTTP `0.0.0.0:4318`)
      - `prometheus` scraping `caddy:9180` every 15 s
      - `journald` with `directory: /var/log/journal` and matches on `COM_DOCKER_COMPOSE_PROJECT` for `afterm`, `group-host` and `caddy`
    - processors:
      - `memory_limiter` (`limit_mib: 64`)
      - `transform/product`: on journald logs, sets `service.namespace` to `group-host` for project `group-host`, to `afterm` for project `afterm`, and to `edge` for project `caddy`. It sets `service.name` to the compose service.
      - `batch`
    - exporter: `otlphttp` to `http://${OBS_PRIVATE_IP}:4318`, with `sending_queue` and `retry_on_failure` on, and a queue size bounded so memory stays under the limit
  - Agent `compose.yml`: `mem_limit: 80m`, `restart: unless-stopped`, read-only mounts of `/var/log/journal` and `/etc/machine-id`.
  - `caddy/Caddyfile`:
    - keeps the existing `on_demand_tls` block
    - adds `servers { metrics { per_host } }` to the global options
    - adds a `:9180 { metrics }` site, reachable only on the docker network (not published)
  - `caddy/compose.yml`: today's `/opt/caddy/compose.yml` plus `logging: journald`.
  - Each site gets `log { output stdout format json }`, with `Cookie` and `Authorization` request headers removed from the logs.

- [ ] **Step 1: Copy the live Caddy files** with `scp hetzner:/opt/caddy/{Caddyfile,compose.yml} caddy/` and `scp 'hetzner:/opt/caddy/sites/*.caddy' caddy/sites/`. Commit them unchanged as `chore: import live caddy config`, so the next diff shows only the changes.
- [ ] **Step 2: Write the agent files and the Caddy changes.**
- [ ] **Step 3: Local check:**
  - `docker build agent` succeeds, and running the image with `--version` prints the pinned version.
  - `otelcol-contrib validate --config collector.yaml` passes, with env set to dummy values.
  - `docker run --rm -v "$PWD/caddy:/etc/caddy" caddy:2 caddy validate --config /etc/caddy/Caddyfile` passes.
- [ ] **Step 4: Commit** `feat: agent collector and edge caddy telemetry`

### Task 11: SLOs per product

**Files:**
- Create: `slo/afterm.yml`, `slo/group-host.yml` (Sloth `prometheus/v1` specs, one per product, `service` = the product), `slo/generate.sh`, and the generated, committed `slo/rules/afterm.yml` and `slo/rules/group-host.yml`

**Interfaces:**
- Consumes: Caddy metric `caddy_http_request_duration_seconds_count` (labels `host` and `code`), server metric `http_server_request_duration_seconds_bucket` (labels `http_route`, `service_namespace`). Use the real names Prometheus produced in Task 8 or 10; check them with `/api/v1/label/__name__/values`.
- Produces, all with window `30d`, Sloth's default burn-rate alerts and no notification routing:
  - `afterm.yml`:
    - `availability`: 5xx error ratio for `host="afterm.at"`, objective `99.5`
    - `api-latency`: ratio of `/api…` route requests slower than **500 ms** (`le="0.5"`), objective `99`. Mark the threshold as provisional, to be tuned after two weeks.
  - `group-host.yml`:
    - `availability`: 5xx error ratio for `host=~"group.nbaglivo.dev|.*\\.groups\\.nbaglivo\\.dev"`, objective `99.5`. The firehose (`/xrpc/com.atproto.sync.subscribeRepos`) is long-lived, so leave it out if its codes skew the ratio.
  - `generate.sh` runs `docker run --rm -v "$PWD:/w" ghcr.io/slok/sloth generate -i /w/<product>.yml -o /w/rules/<product>.yml` for each spec, from its own directory.

- [ ] **Step 1: Write the specs** and run `bash slo/generate.sh`. Expected: both rule files are written.
- [ ] **Step 2: Validate** with `docker run --rm -v "$PWD/slo/rules:/r" --entrypoint promtool prom/prometheus check rules /r/afterm.yml /r/group-host.yml`. Expected: `SUCCESS`.
- [ ] **Step 3: Add an SLO row** to each product's dashboard, showing the remaining error budget for that product's SLOs (Sloth's `slo:sli_error:ratio_rate30d` and related rules, filtered by `sloth_service`).
- [ ] **Step 4: Commit** `feat: slos per product`

### Task 12: Group host privacy page

**Files:**
- Create: `caddy/static/group-host/privacy.html`
- Modify: `caddy/sites/group-host.caddy` (serve `/privacy` from `/srv/group-host/privacy.html` ahead of the console route), `caddy/compose.yml` (mount `./static` at `/srv` read-only)

**Interfaces:**
- Produces: a plain HTML page in English, no scripts, no external assets, at `https://group.nbaglivo.dev/privacy`. It states:
  - who runs the host: Nicolas Baglivo, contact `privacy@afterm.at`
  - that it is an Atmosphere Groups host on Hetzner in Nuremberg, Germany
  - what it stores for each group: name, members, join settings, invites, and the records groups keep on it
  - what its logs record: account DIDs, IP addresses, requests made and their outcome. Logs and request traces are kept 14 days. No tokens or request bodies are recorded.
  - no ads, no tracking, no selling of data
  - how to ask for removal
  - "Last updated" with the date
  - `GROUP_HOST_PRIVACY_POLICY_URL=https://group.nbaglivo.dev/privacy` is set in `/opt/group-host/.env` (Task 13, with Nico's go-ahead, since it restarts the console).

- [ ] **Step 1: Write the page and the site route.**
- [ ] **Step 2: Check** that `caddy validate` passes (as in Task 10), and that a local Caddy run with the site file answers `GET /privacy` with 200 and the page. Use `curl --resolve group.nbaglivo.dev:443:127.0.0.1 -k`, or an `http://` copy of the site block.
- [ ] **Step 3: Commit** `feat: privacy page for the group host`

### Task 13: Deploy script, runbook and rollout

**Files:**
- Create: `deploy.sh`, and expand `README.md` into the runbook
- Modify: `~/.claude/rules/infrastructure.md` (outside the repo, not committed)

**Interfaces:**
- Produces:
  - `deploy.sh obs|agent|caddy`, with ssh hosts from `OBS_HOST` (default `obs`) and `APP_HOST` (default `hetzner`):
    - `obs` runs `test/collector-redaction.sh` first and stops if it fails. Then it rsyncs `obs/` and `slo/rules/` to `/opt/observability` on the obs box, runs `docker compose up -d` (only changed services are recreated), and reloads Prometheus with `curl -X POST localhost:9090/-/reload`.
    - `agent` rsyncs `agent/` to `/opt/otel-agent` on the app box and runs `docker compose up -d --build`.
    - `caddy` rsyncs `caddy/sites/`, `caddy/static/` and `caddy/Caddyfile` to `/opt/caddy`, then runs `caddy reload`. It never recreates the container. A change to `caddy/compose.yml` prints a warning and stops, because that needs the manual recreate.
    - It never touches `/opt/afterm` or `/opt/group-host`.
  - `README.md` runbook, in this order:
    1. Nico creates the obs server (nbg1, 4 GB, Ubuntu, his ssh key) and the Cloud Network `10.0.0.0/16`, and attaches both servers to it.
    2. Nico adds the Cloudflare A record `grafana.nbaglivo.dev` (DNS only).
    3. Builder over ssh:
       - installs Docker on the obs box
       - sets ufw on the obs box (SSH, 80, 443)
       - checks that both boxes see each other's `10.0.0.x` addresses
       - adds `Host obs` to `~/.ssh/config`
       - writes `/opt/observability/.env`
    4. `deploy.sh obs`
    5. Create the `otel` network on the app box, then `deploy.sh agent`.
    6. One-time Caddy switch on the app box. Back up `/opt/caddy`, then `deploy.sh caddy` for the files. Then, in `/opt/caddy`, copy the new `compose.yml` and run `docker compose up -d`. This recreates Caddy, a blip of a few seconds for every site. **Ask Nico before running it.**
    7. Deploy afterm with the new `compose.yml` and image. Set `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-agent:4318` in `/opt/afterm/.env`.
    8. Set `GROUP_HOST_PRIVACY_POLICY_URL` in `/opt/group-host/.env` and recreate group-host's console only. **Ask Nico first.**
    9. Nico logs into Grafana, changes the admin password, and creates the service account `agents` (Viewer) and its token.
    10. Add mcp-grafana to Claude Code: `claude mcp add grafana -e GRAFANA_URL=https://grafana.nbaglivo.dev -e GRAFANA_SERVICE_ACCOUNT_TOKEN=<token> -- docker run --rm -i -e GRAFANA_URL -e GRAFANA_SERVICE_ACCOUNT_TOKEN mcp/grafana -t stdio`. Check the current invocation in mcp-grafana's README.
  - A verification checklist at the end of the runbook (see Step 3).

- [ ] **Step 1: Write `deploy.sh`** (`set -euo pipefail`, rsync with `--delete` per target dir, excluding `.env`) and the runbook. Commit `feat: deploy script and observability runbook`.
- [ ] **Step 2: Roll out** following the runbook. Stop at steps 1, 2, 6, 8 and 9 for Nico.
- [ ] **Step 3: Verify in production.** Each check must pass:
  - Grafana loads over HTTPS and asks for a login. The folders `Afterm.at` and `Group host` each hold their dashboard.
  - A request to `https://afterm.at/api/...` appears as a trace in Tempo with `http.route`, `user.id` and `service.namespace=afterm`.
  - `caddy_http_request_duration_seconds_count` exists in Prometheus for both `afterm.at` and `group.nbaglivo.dev`.
  - group-host log lines can be queried in Loki under `{service_namespace="group-host"}`.
  - The group host dependency panel on Afterm.at's dashboard shows data.
  - The SLO recording rules of both products return values.
  - `https://group.nbaglivo.dev/privacy` loads, and the group-host console links to it.
  - From the laptop, `nc -z <obs public IP> 4318` fails while `4318` is reachable from the app box over `10.0.0.x`.
  - On the app box, `docker stats` shows the agent under 80 MB.
  - In a new Claude Code session, mcp-grafana answers "error rate for afterm.at over the last hour" and "is the group host slowing Afterm.at down?".
- [ ] **Step 4: Update** `~/.claude/rules/infrastructure.md` with:
  - the obs box (IP, location, size) and the Cloud Network
  - `/opt/observability`, `/opt/otel-agent` and the `otel` network
  - the infra repo as the source of `/opt/caddy`
  - Caddy's metrics site and the Grafana DNS record
  - the group host privacy page
