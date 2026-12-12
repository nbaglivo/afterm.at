# Observability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Traces, metrics, structured logs and SLOs for Afterm.at and the group host, sent with OpenTelemetry to a self-hosted Prometheus/Loki/Tempo/Grafana stack on a new box, queryable by agents through `mcp-grafana`.

**Architecture:** The server is instrumented with the OTel Node SDK (`@hono/otel` for incoming requests, undici instrumentation for outgoing `fetch`) and writes structured JSON logs to stdout. On the app box a small agent Collector receives OTLP from the server, scrapes Caddy's metrics and reads container logs from journald, then forwards everything over a Hetzner private network to a gateway Collector on the obs box. The gateway scrubs sensitive attributes and fans out over OTLP to Prometheus, Loki and Tempo, and Grafana sits in front of them. SLOs are Sloth specs compiled to Prometheus rules.

**Tech Stack:** Node 24, Hono, `@opentelemetry/*` JS SDK, `@hono/otel` 1.4.x, OpenTelemetry Collector (contrib), Prometheus 3, Loki 3, Tempo 2, Grafana 12, Sloth, Caddy 2, Docker compose, vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-observability-design.md`

## Global Constraints

- Never record: OAuth tokens, cookies, `Authorization` or other auth headers, request or response bodies, expense descriptions, amounts.
- Recorded: route templates, method, status, duration, error messages and stacks (redacted), user DID, group URIs, MCP tool names and outcomes, client IDs, IP and path in edge access logs.
- No DIDs or other per-user values as metric labels.
- Retention: Loki **14 days** (`336h`), Tempo **14 days** (`336h`), Prometheus **90 days** (`90d`).
- No browser instrumentation of the web app.
- Telemetry is off unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set: local dev and tests send nothing.
- Obs box: Hetzner **nbg1**, 4 GB. All ingest travels over the Hetzner Cloud Network. Only SSH and 80/443 face the internet. Ports Docker publishes bind to the private IP, because Docker-published ports bypass ufw.
- Grafana is public at `grafana.nbaglivo.dev` behind Caddy and HTTPS, with anonymous access and sign-up off. Agents use a **Viewer** service-account token.
- The agent Collector on the app box is memory-limited to **≤ 80 MB**.
- Deploys run through `deploy/observability/deploy.sh` from the laptop. They never restart the apps and never recreate the app box's Caddy, except the one-time recreate in Task 9. Secrets live in `.env` on the boxes, never in the repo.
- Everything is open source and unmodified. Config files carry no comments (user rule). That applies to JSON, and YAML too wherever it's practical.
- Commit after each task with conventional commits, lowercase. Never push.
- When an OTel, Hono, Collector, Loki, Tempo, Grafana, Sloth or Caddy API is uncertain, check current docs (Context7 if available) before writing it.

## Review Focus

1. **OAuth query strings:** `/oauth/*` callbacks carry `code` and `state` in the query string, and `@hono/otel` puts the full URL with query in `url.full` by default. Expect no query string on any incoming or outgoing span. → Task 2 test `strips query strings from url.full`, Task 5 marker test over the OAuth callback.
2. **Errors that echo the expense back:** an error from the group host or ledger whose message contains the submitted description or amount (e.g. a validation message that quotes the record). Expect the message to be logged and recorded with those values replaced by `[redacted]`. → Task 5 `marker never leaves the process`.
3. **Failures that still return 200:** a history write that fails, or a read-back that fails after a successful add. Expect the request span to carry an exception event and an `afterm.history.write.failures` increment while the response stays 200. → Task 3 test.
4. **A crash the SDK can't flush:** the OTLP endpoint is down when the process dies. Expect the fatal JSON line on stdout regardless, and exit within 3 s instead of hanging. → Task 4 test `exits even if flush hangs`.
5. **Obs box down or unreachable:** the server must keep serving with no added latency (batching exporters, no awaits on export in the request path), and the agent Collector must not grow past its memory limit. → Task 2 test `requests succeed when the exporter fails`, and `memory_limiter` in Task 9's agent config.

---

## File Structure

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

Deploy (`deploy/observability/`, new):
- `obs/`: compose for the obs box (gateway Collector, Prometheus, Loki, Tempo, Grafana, Caddy) with each service's config, and `grafana/provisioning/` (datasources and dashboards)
- `agent/`: compose, Dockerfile and config for the agent Collector on the app box
- `slo/`: Sloth specs and the generated rules
- `test/`: Collector redaction test
- `deploy.sh`, `README.md` (runbook)
- Modified: `deploy/compose.yml`, `deploy/proxy/*.caddy`, `deploy/README.md`, `.github/workflows/images.yml`

---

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
  - `startTelemetry(env: NodeJS.ProcessEnv): { shutdown(timeoutMs?: number): Promise<void> } | null`. It returns `null` when `OTEL_EXPORTER_OTLP_ENDPOINT` is unset. Otherwise it starts a `NodeSDK` with service name `OTEL_SERVICE_NAME` (default `afterm-server`), the batch OTLP/HTTP trace exporter, a periodic OTLP/HTTP metric exporter (60 s interval), and `UndiciInstrumentation`. The undici `requestHook` sets `url.full` to origin plus path. No HTTP instrumentation: `@hono/otel` owns server spans.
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

### Task 7: Obs box stack

**Files:**
- Create in `deploy/observability/obs/`: `compose.yml`, `collector.yaml`, `prometheus.yml`, `loki.yaml`, `tempo.yaml`, `Caddyfile`, `.env.example`, `grafana/provisioning/datasources/datasources.yaml`, `grafana/provisioning/dashboards/dashboards.yaml`, `grafana/dashboards/overview.json`

**Interfaces:**
- Produces, used by Tasks 8–11:
  - The gateway Collector accepts OTLP gRPC `4317` and HTTP `4318`. Compose publishes them as `${PRIVATE_IP}:4317` and `${PRIVATE_IP}:4318` (`PRIVATE_IP` in `.env`).
  - Gateway pipelines:
    - traces → `otlp/tempo` (`tempo:4317`)
    - metrics → `otlphttp/prometheus` (`http://prometheus:9090/api/v1/otlp`)
    - logs → `otlphttp/loki` (`http://loki:3100/otlp`)
  - Every pipeline uses processors `memory_limiter`, `attributes/scrub`, `transform/scrub`, `redaction`, `batch`, in that order:
    - `attributes/scrub`: deletes keys matching `http\.request\.header\..*`, `http\.response\.header\..*`, `http\.request\.body.*`, `http\.response\.body.*`, `url\.query`
    - `transform/scrub`: on spans, sets `url.full` to itself with everything from `?` removed. On logs, replaces in the body `Bearer \S+`, `DPoP \S+` and JWT patterns with `[token]`.
    - `redaction`: `allow_all_keys: true`, `blocked_values` for JWT and bearer patterns
  - Prometheus: `--web.enable-otlp-receiver`, `--storage.tsdb.retention.time=90d`, `--web.enable-remote-write-receiver` off, and `rule_files: [/etc/prometheus/rules/*.yml]` mounted from `../slo/rules`.
  - Loki: single binary, filesystem storage, `limits_config.retention_period: 336h`, compactor `retention_enabled: true`, `allow_structured_metadata: true`.
  - Tempo: local storage, `compactor.compaction.block_retention: 336h`, OTLP gRPC receiver, and a metrics generator off.
  - Grafana:
    - `GF_AUTH_ANONYMOUS_ENABLED=false`, `GF_USERS_ALLOW_SIGN_UP=false`, `GF_SERVER_ROOT_URL=https://grafana.nbaglivo.dev`, admin password from `.env`
    - Provisioned datasources with fixed uids `prometheus`, `loki`, `tempo`. Tempo is linked to Loki by trace id. Loki has a derived field `trace_id` linking to Tempo.
  - Caddy serves `grafana.nbaglivo.dev`, reverse-proxied to `grafana:3000`. It is the only service publishing public ports (80, 443).
  - Dashboard `overview.json` (uid `afterm-overview`) has these panels:
    - requests/s by host (Caddy)
    - 5xx ratio by host
    - p50/p95 latency by route (`http_server_request_duration_seconds`)
    - MCP tool calls by outcome
    - history write failures
    - server starts: the LogQL count of `event="server.start"`, which shows restarts
    - recent error logs (`level=~"error|fatal"`)

- [ ] **Step 1: Write the files.**
- [ ] **Step 2: Local smoke test:** set `PRIVATE_IP=127.0.0.1` and run `docker compose -f deploy/observability/obs/compose.yml up -d`. Then `docker run --rm --network host ghcr.io/open-telemetry/opentelemetry-collector-contrib/telemetrygen:latest traces --otlp-insecure --otlp-endpoint 127.0.0.1:4317 --traces 5`, and the same for `metrics` and `logs`.
- [ ] **Step 3: Verify** through the backends' APIs, from inside the compose network:
  - Tempo `GET /api/search?limit=5` returns traces.
  - Prometheus `GET /api/v1/query?query=gen` has results.
  - Loki `GET /loki/api/v1/query_range?query={service_name="telemetrygen"}` has lines.
  - Grafana `GET /api/health` returns ok.
  - Grafana `GET /api/datasources` lists the 3 uids.
- [ ] **Step 4: Tear down** with `docker compose ... down -v`.
- [ ] **Step 5: Commit** `feat: observability stack for the obs box`

### Task 8: Collector redaction test in CI

**Files:**
- Create: `deploy/observability/test/collector-redaction.sh`, `deploy/observability/test/payload.json`, `deploy/observability/test/collector.test.yaml`
- Modify: `.github/workflows/images.yml` (add a job `collector-redaction`, which the `build` job `needs` alongside `test`)

**Interfaces:**
- Consumes: the gateway processors in `deploy/observability/obs/collector.yaml` (Task 7)
- Produces: `collector-redaction.sh`:
  1. runs otelcol-contrib, at the same image tag as the gateway, with `collector.test.yaml`. That file has the OTLP HTTP receiver, the **processors section copied by the script from `obs/collector.yaml`** (with `yq`, so the two can't drift), and a `file` exporter writing to a mounted dir
  2. POSTs `payload.json` to `/v1/traces` and `/v1/logs`
  3. waits for the output and checks it
  4. exits non-zero if any check fails

- [ ] **Step 1: Write the payload.** Use a span with attributes `http.request.header.authorization: ["Bearer eyJa.eyJb.sig"]`, `http.request.header.cookie`, `http.request.body: "x"`, `url.full: "https://afterm.at/oauth/callback?code=SECRET"`, and a log whose body contains `Bearer abc123`.
- [ ] **Step 2: Write the script.** Run `bash deploy/observability/test/collector-redaction.sh`. Expected:
  - PASS, with the output free of `eyJa`, `SECRET`, `abc123`, `http.request.header` and `http.request.body`
  - `url.full == "https://afterm.at/oauth/callback"`
- [ ] **Step 3: Check that the test can fail.** Temporarily remove `attributes/scrub` from `obs/collector.yaml` and run the script. Expected: FAIL. Restore it.
- [ ] **Step 4: Add the CI job** (ubuntu-latest, docker available, `yq` preinstalled).
- [ ] **Step 5: Commit** `ci: test the gateway collector's scrubbing`

### Task 9: App box: agent Collector, Caddy and afterm wiring

**Files:**
- Create in `deploy/observability/agent/`: `Dockerfile`, `compose.yml`, `collector.yaml`, `.env.example`
- Modify: `deploy/compose.yml` (server: env `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-agent:4318` and `OTEL_SERVICE_NAME=afterm-server`, joins external network `otel`, and `logging: journald` for server and web with the same options as group-host's `x-logging`), `deploy/proxy/afterm.caddy` and `deploy/proxy/group-host.caddy` (add `log { output stdout format json }` and drop `Cookie` and `Authorization` request headers from logs), `deploy/README.md` (Caddy global options `servers { metrics { per_host } }`, a metrics site `:9180 { metrics }` bound inside the container only, and Caddy logging through journald)

**Interfaces:**
- Consumes: gateway OTLP at `${OBS_PRIVATE_IP}:4318` (Task 7)
- Produces:
  - Docker network `otel` (external, created by the runbook). The agent has alias `otel-agent` on it and also joins `edge`, so it can scrape `caddy:9180`.
  - `Dockerfile`: `FROM debian:bookworm-slim`. Installs `systemd` (for `journalctl`) and the `otelcol-contrib` `.deb` at the pinned version used by the gateway. Runs as root, read-only use only.
  - Agent `collector.yaml`:
    - receivers:
      - `otlp` (HTTP `0.0.0.0:4318`)
      - `prometheus` scraping `caddy:9180` every 15 s
      - `journald` with `directory: /var/log/journal` and matches on `CONTAINER_TAG` or `COM_DOCKER_COMPOSE_PROJECT` for `afterm`, `group-host` and `caddy`
    - processors:
      - `memory_limiter` (`limit_mib: 64`)
      - `resource` setting `service.name` from the compose project and service fields of journald entries
      - `batch`
    - exporter: `otlphttp` to `http://${OBS_PRIVATE_IP}:4318`, with `sending_queue` and `retry_on_failure` on, and a queue size bounded so memory stays under the limit
  - Agent `compose.yml`: `mem_limit: 80m`, `restart: unless-stopped`, read-only mounts of `/var/log/journal` and `/etc/machine-id`.

- [ ] **Step 1: Write the files and edits.**
- [ ] **Step 2: Local check:** `docker build deploy/observability/agent` succeeds, and running the image with `--version` prints the pinned version. Validate the agent config with `otelcol-contrib validate --config collector.yaml`, with env set to dummy values.
- [ ] **Step 3: Check** that `docker compose -f deploy/compose.yml config` and `docker compose -f deploy/observability/agent/compose.yml config` both parse.
- [ ] **Step 4: Commit** `feat: agent collector and app box wiring for telemetry`

### Task 10: SLOs

**Files:**
- Create: `deploy/observability/slo/slos.yml` (Sloth `prometheus/v1` spec), `deploy/observability/slo/generate.sh`, `deploy/observability/slo/rules/slos.yml` (generated, committed)

**Interfaces:**
- Consumes: Caddy metric `caddy_http_request_duration_seconds_count` (labels `host` and `code`), server metric `http_server_request_duration_seconds_bucket` (label `http_route`). Use the real names Prometheus produced in Task 7 or 9; check them with `/api/v1/label/__name__/values`.
- Produces three SLOs, objective `99.5`, window `30d`, with Sloth's default page and ticket burn-rate alerts and no `alerting.page_alert` routing:
  - `afterm-availability`: error ratio of 5xx for `host="afterm.at"`
  - `group-host-availability`: error ratio of 5xx for `host="group.nbaglivo.dev"`
  - `afterm-api-latency`: ratio of `/api…` route requests slower than **500 ms** (`le="0.5"`), objective `99`. Mark the threshold as provisional, to be tuned after two weeks.
  - `generate.sh` runs `docker run --rm -v "$PWD:/w" ghcr.io/slok/sloth generate -i /w/slos.yml -o /w/rules/slos.yml` from its own directory.

- [ ] **Step 1: Write `slos.yml`** and run `bash deploy/observability/slo/generate.sh`. Expected: `rules/slos.yml` is written.
- [ ] **Step 2: Validate** with `docker run --rm -v "$PWD/deploy/observability/slo/rules:/r" --entrypoint promtool prom/prometheus check rules /r/slos.yml`. Expected: `SUCCESS`.
- [ ] **Step 3: Add an SLO row** to `overview.json` with the error budget remaining per SLO (`slo:sli_error:ratio_rate30d` and the related Sloth recording rules).
- [ ] **Step 4: Commit** `feat: slos for availability and api latency`

### Task 11: Deploy script, runbook and rollout

**Files:**
- Create: `deploy/observability/deploy.sh`, `deploy/observability/README.md`
- Modify: `~/.claude/rules/infrastructure.md` (outside the repo, not committed)

**Interfaces:**
- Produces:
  - `deploy.sh obs|agent|caddy`, with ssh hosts from `OBS_HOST` (default `obs`) and `APP_HOST` (default `hetzner`):
    - `obs` rsyncs `obs/` and `slo/rules/` to `/opt/observability` on the obs box and runs `docker compose up -d`. Compose only recreates changed services. Prometheus rules are reloaded with `curl -X POST localhost:9090/-/reload`, which needs `--web.enable-lifecycle`; add that flag in Task 7's compose.
    - `agent` rsyncs `agent/` to `/opt/otel-agent` on the app box and runs `docker compose up -d --build`.
    - `caddy` copies the changed site files to `/opt/caddy/sites/` and runs `caddy reload`. It never recreates the container.
    - It never touches `/opt/afterm`. Afterm's compose change ships through the normal app deploy.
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
    6. One-time Caddy change on the app box: add the global metrics options, the `:9180` site and journald logging to `/opt/caddy`, then `docker compose up -d` there. This recreates Caddy, a blip of a few seconds for every site. **Ask Nico before running it.**
    7. Deploy afterm with the new `compose.yml` and image.
    8. Nico logs into Grafana, changes the admin password, and creates the service account `agents` (Viewer) and its token.
    9. Add mcp-grafana to Claude Code: `claude mcp add grafana -e GRAFANA_URL=https://grafana.nbaglivo.dev -e GRAFANA_SERVICE_ACCOUNT_TOKEN=<token> -- docker run --rm -i -e GRAFANA_URL -e GRAFANA_SERVICE_ACCOUNT_TOKEN mcp/grafana -t stdio`. Check the current invocation in mcp-grafana's README.
  - A verification checklist at the end of the runbook (see Step 3).

- [ ] **Step 1: Write `deploy.sh`** (`set -euo pipefail`, rsync with `--delete` per target dir, excluding `.env`) and the runbook. Commit `feat: observability deploy script and runbook`.
- [ ] **Step 2: Roll out** following the runbook. Stop at steps 1, 2, 6 and 8 for Nico.
- [ ] **Step 3: Verify in production.** Each check must pass:
  - Grafana loads over HTTPS and asks for a login.
  - A request to `https://afterm.at/api/...` appears as a trace in Tempo with `http.route` and `user.id`.
  - `caddy_http_request_duration_seconds_count{host="afterm.at"}` exists in Prometheus.
  - group-host log lines can be queried in Loki.
  - SLO recording rules return values.
  - From the laptop, `nc -z <obs public IP> 4318` fails while `4318` is reachable from the app box over `10.0.0.x`.
  - `free -h` on the app box: the agent uses under 80 MB (`docker stats`).
  - In a new Claude Code session, mcp-grafana answers "error rate for afterm.at over the last hour".
- [ ] **Step 4: Update** `~/.claude/rules/infrastructure.md` with the obs box (IP, location, size), the Cloud Network, `/opt/observability`, `/opt/otel-agent`, the `otel` network, Caddy's metrics site and the Grafana DNS record.
