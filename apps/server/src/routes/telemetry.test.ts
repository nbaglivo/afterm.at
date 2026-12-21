import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { context, SpanKind } from '@opentelemetry/api';
import { suppressTracing } from '@opentelemetry/core';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { ignoreSuppressed, undiciRequestHook } from '../telemetry/sdk.ts';
import { beforeEach, describe, expect, it } from 'vitest';
import { signSession } from '../auth/cookie.ts';
import { createApp } from './app.ts';
import { openDatabase, SqliteLedger } from '../storage/ledger-db.ts';
import { SqliteWelcome } from '../storage/welcome.ts';
import { SqlitePendingSetup } from '../storage/pending-setup.ts';
import { MigratingLedger } from '../storage/ledger.ts';
import { HistoryService } from '../history/service.ts';
import { SqliteConfirmations } from '../storage/confirmations.ts';
import { captureLogs, setupTestTelemetry } from '../telemetry/testing.test-util.ts';
import { FakeAuth, MemoryHistory, MemoryPreferences, MemoryStorage, FakeFinder } from './fakes.test-util.ts';

const secret = 'x'.repeat(32);
const group = 'did:plc:group0000000000000000000';
const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

const telemetry = setupTestTelemetry();
let app: ReturnType<typeof createApp>;
let memoryHistory: MemoryHistory;

beforeEach(async () => {
  await telemetry.reset();
  const auth = new FakeAuth();
  const storage = new MemoryStorage();
  const db = openDatabase(':memory:');
  app = createApp({
    auth,
    finder: new FakeFinder(),
    welcome: new SqliteWelcome(openDatabase(':memory:')),
    pendingSetup: new SqlitePendingSetup(openDatabase(':memory:')),
    storage,
    ledger: new MigratingLedger(new SqliteLedger(db), storage),
    history: new HistoryService(new SqliteConfirmations(db), (memoryHistory = new MemoryHistory())),
    preferences: new MemoryPreferences(),
    config: { cookieSecret: secret, webUrl: 'http://web.test', publicUrl: 'http://api.test' }
  });
  auth.handles.set(alice, 'alice.test');
  storage.addMember(group, alice, ['admin', 'member']);
  auth.connect(alice, group);
});

const getGroup = () => app.request(`/api/groups/${group}`, { headers: { cookie: `afterm_session=${signSession(alice, secret)}` } });
const serverSpan = () => telemetry.spans().find((s) => s.attributes['http.route'] !== undefined);

describe('request tracing', () => {
  it('names server spans by route template', async () => {
    expect((await getGroup()).status).toBe(200);
    const span = serverSpan();
    expect(span?.attributes['http.route']).toBe('/api/groups/:group');
    expect(span?.name).toContain('/api/groups/:group');
    expect(span?.name).not.toContain('did:plc');
  });

  it('sets user.id on api spans', async () => {
    await getGroup();
    expect(serverSpan()?.attributes['user.id']).toBe(alice);
  });

  it('strips query strings from url.full', async () => {
    await app.request('/oauth/callback?code=SECRETCODE&state=S1');
    const spans = telemetry.spans();
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans)
      for (const value of Object.values(span.attributes)) {
        expect(String(value)).not.toContain('SECRETCODE');
        expect(String(value)).not.toContain('?');
      }
  });

  it('records request duration by route', async () => {
    await getGroup();
    const points = (await telemetry.metrics())
      .flatMap((r) => r.scopeMetrics)
      .flatMap((s) => s.metrics)
      .filter((m) => m.descriptor.name === 'http.server.request.duration')
      .flatMap((m) => m.dataPoints as { attributes: Record<string, unknown> }[]);
    expect(points.some((p) => p.attributes['http.route'] === '/api/groups/:group')).toBe(true);
  });
});

describe('outgoing requests', () => {
  it('keeps query strings off client spans', async () => {
    const instrumentation = new UndiciInstrumentation({ requestHook: undiciRequestHook });
    const server = createServer((_req, res) => res.end('ok'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      await (await fetch(`http://127.0.0.1:${port}/token?code=SECRET`)).text();
      const spans = telemetry.spans().filter((s) => s.kind === SpanKind.CLIENT);
      expect(spans.length).toBeGreaterThan(0);
      for (const span of spans)
        for (const value of Object.values(span.attributes)) expect(String(value)).not.toContain('SECRET');
    } finally {
      instrumentation.disable();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('outgoing requests with tracing suppressed', () => {
  // The client duration metric carries the server's address, which can be a group's handle.
  it('leaves neither spans nor metrics', async () => {
    const instrumentation = new UndiciInstrumentation({ ignoreRequestHook: ignoreSuppressed, requestHook: undiciRequestHook });
    const server = createServer((_req, res) => res.end('ok'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const durations = async () =>
      (await telemetry.metrics())
        .flatMap((r) => r.scopeMetrics)
        .flatMap((s) => s.metrics)
        .filter((m) => m.descriptor.name === 'http.client.request.duration')
        .flatMap((m) => m.dataPoints as unknown[]);
    const get = async () => (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)).text();
    const clientSpans = () => telemetry.spans().filter((s) => s.kind === SpanKind.CLIENT);
    try {
      await context.with(suppressTracing(context.active()), get);
      expect(clientSpans()).toHaveLength(0);
      expect(await durations()).toHaveLength(0);
      await get();
      expect(clientSpans()).toHaveLength(1);
      expect(await durations()).toHaveLength(1);
    } finally {
      instrumentation.disable();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('errors and failures', () => {
  it('history failure shows on the span while the response is 200', async () => {
    memoryHistory.refuse = 'down';
    const res = await app.request(`/api/groups/${group}/expenses`, {
      method: 'POST',
      headers: { cookie: `afterm_session=${signSession(alice, secret)}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Taxi',
        amount: 900,
        currency: 'EUR',
        paidBy: alice,
        split: { $type: 'at.afterm.expense#equal', participants: [alice] }
      })
    });
    expect(res.status).toBe(201);
    expect(serverSpan()?.events.filter((e) => e.name === 'exception')).toHaveLength(1);
    const points = (await telemetry.metrics())
      .flatMap((r) => r.scopeMetrics)
      .flatMap((s) => s.metrics)
      .filter((m) => m.descriptor.name === 'afterm.history.write.failures')
      .flatMap((m) => m.dataPoints as { value: number }[]);
    expect(points.reduce((sum, p) => sum + p.value, 0)).toBe(1);
  });

  it('unhandled error logs http.unhandled at error level', async () => {
    app.get('/boom', () => {
      throw new Error('kaboom');
    });
    const logs = captureLogs();
    const res = await app.request('/boom');
    expect(res.status).toBe(500);
    const entry = logs.entries().find((l) => l.event === 'http.unhandled');
    expect(entry?.level).toBe('error');
  });

  it('keeps a payment amount and note out of logs and span events when the write echoes them', async () => {
    const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
    const storage = new MemoryStorage();
    const db = openDatabase(':memory:');
    const failing = new MigratingLedger(new SqliteLedger(db), storage);
    failing.write = async () => {
      throw new Error('rejected: amount 987654 note "Secret rent"');
    };
    const auth = new FakeAuth();
    const echoApp = createApp({
      auth,
      finder: new FakeFinder(),
      welcome: new SqliteWelcome(openDatabase(':memory:')),
      pendingSetup: new SqlitePendingSetup(openDatabase(':memory:')),
      storage,
      ledger: failing,
      history: new HistoryService(new SqliteConfirmations(db), new MemoryHistory()),
      preferences: new MemoryPreferences(),
      config: { cookieSecret: secret, webUrl: 'http://web.test', publicUrl: 'http://api.test' }
    });
    storage.addMember(group, alice, ['admin', 'member']);
    storage.addMember(group, bob, ['member']);
    auth.connect(alice, group);
    const logs = captureLogs();
    const res = await echoApp.request(`/api/groups/${group}/payments`, {
      method: 'POST',
      headers: { cookie: `afterm_session=${signSession(alice, secret)}`, 'content-type': 'application/json' },
      body: JSON.stringify({ to: bob, amount: 987654, currency: 'EUR', note: 'Secret rent' })
    });
    expect(res.status).toBe(500);
    const events = JSON.stringify(telemetry.spans().flatMap((s) => s.events));
    const text = logs.text();
    expect(text).toContain('http.unhandled');
    for (const secretValue of ['987654', 'Secret rent']) {
      expect(text).not.toContain(secretValue);
      expect(events).not.toContain(secretValue);
    }
  });
});
