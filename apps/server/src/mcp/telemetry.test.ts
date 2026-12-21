import { beforeEach, describe, expect, it } from 'vitest';
import { setupTestTelemetry } from '../telemetry/testing.test-util.ts';
import { createExpenses } from '../expenses/service.ts';
import { HistoryService } from '../history/service.ts';
import { OAuthStore } from '../oauth/store.ts';
import { createApp } from '../routes/app.ts';
import { FakeAuth, MemoryHistory, MemoryPreferences, MemoryStorage, FakeFinder } from '../routes/fakes.test-util.ts';
import { SqliteConfirmations } from '../storage/confirmations.ts';
import { openDatabase, SqliteLedger } from '../storage/ledger-db.ts';
import { SqliteWelcome } from '../storage/welcome.ts';
import { SqlitePendingSetup } from '../storage/pending-setup.ts';
import { MigratingLedger } from '../storage/ledger.ts';

const issuer = 'https://afterm.at';
const resource = `${issuer}/mcp`;
const WEB = 'https://web.test';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const cookieSecret = 'x'.repeat(32);
const trip = 'did:plc:trip0000000000000000000000';
const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';

let clock: number;
let store: OAuthStore;
let app: ReturnType<typeof createApp>;

const telemetry = setupTestTelemetry();

beforeEach(async () => {
  await telemetry.reset();
  clock = Date.now();
  const db = openDatabase(':memory:');
  store = new OAuthStore(db, () => clock);
  const auth = new FakeAuth();
  const storage = new MemoryStorage();
  storage.addMember(trip, alice, ['admin', 'member']);
  storage.addMember(trip, bob, ['member']);
  auth.connect(alice, trip);
  auth.handles.set(alice, 'alice.test');
  auth.handles.set(bob, 'bob.test');
  const ledger = new MigratingLedger(new SqliteLedger(db), storage);
  const history = new HistoryService(new SqliteConfirmations(db), new MemoryHistory());
  const expenses = createExpenses({ auth, storage, ledger, history, historyTimeoutMs: 3000 });
  app = createApp({
    auth,
    finder: new FakeFinder(),
    welcome: new SqliteWelcome(openDatabase(':memory:')),
    pendingSetup: new SqlitePendingSetup(openDatabase(':memory:')),
    storage,
    ledger,
    history,
    preferences: new MemoryPreferences(),
    config: { cookieSecret, webUrl: WEB, publicUrl: issuer },
    oauth: { store, issuer, resource, webUrl: WEB },
    mcp: {
      store,
      issuer,
      resource,
      tools: { auth, storage, expenses, displayNames: async () => ({ [alice]: 'Alice' }), webUrl: WEB }
    }
  });
});

/** An access token for `user`, bound to `boundTo`. */
const tokenFor = (user = alice, boundTo = resource) => {
  const client = { clientId: 'c1', kind: 'dcr' as const, name: 'Claude', redirectUris: [CALLBACK], createdAt: new Date(clock).toISOString() };
  store.saveClient(client);
  const conn = store.connect(user, client, CALLBACK);
  return store.issueTokens(conn.id, boundTo, 'expenses').accessToken;
};

let nextId = 1;
const post = (body: unknown, headers: Record<string, string> = {}) =>
  app.request('/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
      ...headers
    },
    body: JSON.stringify(body)
  });

/** The JSON-RPC message in a JSON or an SSE answer. */
const message = async (res: Response) => {
  const text = await res.text();
  if (!res.headers.get('content-type')?.includes('text/event-stream')) return JSON.parse(text);
  const data = text
    .split('\n')
    .filter((l) => l.startsWith('data:'))
    .map((l) => l.slice(5).trim())
    .filter(Boolean);
  return JSON.parse(data.at(-1)!);
};

const rpc = async (token: string, method: string, params: unknown = {}) => {
  const res = await post({ jsonrpc: '2.0', id: nextId++, method, params }, { authorization: `Bearer ${token}` });
  expect(res.status).toBe(200);
  return message(res);
};
const initialize = (token: string) =>
  rpc(token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' } });
const call = async (token: string, name: string, args: Record<string, unknown>) => {
  await initialize(token);
  return (await rpc(token, 'tools/call', { name, arguments: args })).result;
};


describe('mcp telemetry', () => {
  it('each tool call is a span with outcome', async () => {
    const result = await call(tokenFor(), 'list_groups', {});
    expect(result.isError).toBeFalsy();
    const span = telemetry.spans().find((s) => s.name === 'mcp.tool list_groups');
    expect(span?.attributes['mcp.tool']).toBe('list_groups');
    expect(span?.attributes['mcp.outcome']).toBe('ok');
    expect(span?.attributes['user.id']).toBe(alice);
    const points = (await telemetry.metrics())
      .flatMap((r) => r.scopeMetrics)
      .flatMap((s) => s.metrics)
      .filter((m) => m.descriptor.name === 'afterm.mcp.tool.calls')
      .flatMap((m) => m.dataPoints as { attributes: Record<string, unknown>; value: number }[]);
    expect(points.some((p) => p.attributes.tool === 'list_groups' && p.attributes.outcome === 'ok' && p.value === 1)).toBe(true);
  });

  it('records a tool-level NotFound as an outcome, not as a span error', async () => {
    const result = await call(tokenFor(), 'get_balance', { group: 'nowhere' });
    expect(result.isError).toBe(true);
    const span = telemetry.spans().find((s) => s.name === 'mcp.tool get_balance');
    expect(span?.attributes['mcp.outcome']).toBe('NotFound');
    expect(span?.status.code).not.toBe(2);
    const points = (await telemetry.metrics())
      .flatMap((r) => r.scopeMetrics)
      .flatMap((s) => s.metrics)
      .filter((m) => m.descriptor.name === 'afterm.mcp.tool.calls')
      .flatMap((m) => m.dataPoints as { attributes: Record<string, unknown> }[]);
    expect(points.some((p) => p.attributes.tool === 'get_balance' && p.attributes.outcome === 'NotFound')).toBe(true);
  });
});
