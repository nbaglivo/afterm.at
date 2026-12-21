import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signSession } from '../auth/cookie.ts';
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
import { captureLogs } from '../telemetry/testing.test-util.ts';

const issuer = 'https://afterm.at';
const resource = `${issuer}/mcp`;
const WEB = 'https://web.test';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const cookieSecret = 'x'.repeat(32);
const trip = 'did:plc:trip0000000000000000000000';
const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const CHALLENGE = `Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource/mcp", scope="expenses"`;

let clock: number;
let store: OAuthStore;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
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
afterEach(() => vi.restoreAllMocks());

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

const initBody = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' } }
};

describe('auth', () => {
  it('stops a token from the real OAuth flow once the person disconnects the assistant', async () => {
    const cookie = { cookie: `afterm_session=${signSession(alice, cookieSecret)}`, 'content-type': 'application/json' };
    const verifier = 'v'.repeat(43);
    const reg = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Claude', redirect_uris: [CALLBACK] })
    });
    const clientId = (await reg.json()).client_id as string;
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: CALLBACK,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      state: 'xyz',
      resource,
      scope: 'expenses'
    });
    const auth = await app.request(`/oauth/authorize?${params}`);
    const req = new URL(auth.headers.get('location')!).searchParams.get('request')!;
    const approve = await app.request(`/api/oauth/requests/${req}/approve`, { method: 'POST', headers: cookie });
    const code = new URL((await approve.json()).redirect).searchParams.get('code')!;
    const tok = await app.request('/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: CALLBACK, client_id: clientId, code_verifier: verifier }).toString()
    });
    expect(tok.status).toBe(200);
    const accessToken = (await tok.json()).access_token as string;

    expect((await post(initBody, { authorization: `Bearer ${accessToken}` })).status).toBe(200);

    const list = await (await app.request('/api/connections', { headers: cookie })).json();
    expect(list.connections).toHaveLength(1);
    const del = await app.request(`/api/connections/${list.connections[0].id}`, { method: 'DELETE', headers: cookie });
    expect(del.status).toBe(200);

    const after = await post(initBody, { authorization: `Bearer ${accessToken}` });
    expect(after.status).toBe(401);
    expect(after.headers.get('www-authenticate')).toBe(CHALLENGE);
  });

  it('401 without a token', async () => {
    const res = await post(initBody);
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe(CHALLENGE);
  });

  it('401 for an expired token', async () => {
    const token = tokenFor();
    clock += 3601_000;
    const res = await post(initBody, { authorization: `Bearer ${token}` });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe(CHALLENGE);
  });

  it('401 for an unknown token', async () => {
    const res = await post(initBody, { authorization: 'Bearer nope' });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe(CHALLENGE);
  });

  it('401 for a token bound to another resource', async () => {
    const res = await post(initBody, { authorization: `Bearer ${tokenFor(alice, 'https://other.test/mcp')}` });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe(CHALLENGE);
  });

  it('403 for a foreign Origin', async () => {
    const res = await post(initBody, { authorization: `Bearer ${tokenFor()}`, origin: 'https://evil.test' });
    expect(res.status).toBe(403);
  });

  it('allows the issuer origin and no Origin at all', async () => {
    const token = tokenFor();
    expect((await post(initBody, { authorization: `Bearer ${token}`, origin: issuer })).status).toBe(200);
    expect((await post(initBody, { authorization: `Bearer ${token}` })).status).toBe(200);
  });
});

describe('tools', () => {
  it('tools/list returns the three tools', async () => {
    const token = tokenFor();
    await initialize(token);
    const { result } = await rpc(token, 'tools/list');
    expect(result.tools.map((t: { name: string }) => t.name).sort()).toEqual(['add_expense', 'get_balance', 'list_groups']);
    for (const t of result.tools) expect(t.inputSchema).toMatchObject({ type: 'object' });
    const add = result.tools.find((t: { name: string }) => t.name === 'add_expense');
    expect(add.inputSchema.properties.amount).toMatchObject({
      type: 'string',
      description: "Decimal amount in the currency's units, digits only, e.g. 12.50"
    });
  });

  it('add_expense end to end', async () => {
    const out = await call(tokenFor(), 'add_expense', { group: 'trip', title: 'Beer', amount: '10', currency: 'EUR' });
    expect(out.isError).toBeFalsy();
    expect(out.structuredContent.status).toBe('added');
    expect(out.content).toHaveLength(1);
    expect(out.content[0].text).toBe('Added "Beer" (10.00 EUR) to Trip, split among 2. Your balance there: 5.00 EUR.');
  });

  it('a repeat says it was already added', async () => {
    const token = tokenFor();
    const args = { group: 'trip', title: 'Beer', amount: '10', currency: 'EUR' };
    await call(token, 'add_expense', args);
    const out = await call(token, 'add_expense', args);
    expect(out.structuredContent.status).toBe('duplicate');
    expect(out.content[0].text).toMatch(/^Already added just now: /);
  });

  it('list_groups and get_balance answer', async () => {
    const token = tokenFor();
    const listed = await call(token, 'list_groups', {});
    expect(listed.structuredContent.groups.map((g: { id: string }) => g.id)).toEqual([trip]);
    expect(listed.content[0].text).toContain('Trip');
    const balance = await call(token, 'get_balance', { group: 'trip' });
    expect(balance.structuredContent.ok).toBe(true);
    expect(balance.content).toHaveLength(1);
  });

  it('tool error', async () => {
    const out = await call(tokenFor(), 'add_expense', { group: 'nowhere', title: 'Beer', amount: '10' });
    expect(out.isError).toBe(true);
    expect(out.structuredContent.code).toBe('NotFound');
    expect(out.content[0].text).toBe(out.structuredContent.message);
  });

  it('logs one line per call', async () => {
    const token = tokenFor();
    await initialize(token);
    const logs = captureLogs();
    await rpc(token, 'tools/call', { name: 'add_expense', arguments: { group: 'trip', title: 'Secret beer', amount: '12.34' } });
    await rpc(token, 'tools/call', { name: 'get_balance', arguments: { group: 'nowhere' } });
    const all = logs.text();
    const lines = logs.entries().filter((e) => e.event === 'mcp.tool');
    logs.restore();
    expect(lines.map(({ tool, user, group, outcome }) => ({ tool, user, group, outcome }))).toEqual([
      { tool: 'add_expense', user: alice, group: trip, outcome: 'ok' },
      { tool: 'get_balance', user: alice, group: '-', outcome: 'NotFound' }
    ]);
    expect(all).not.toContain('Secret');
    expect(all).not.toContain('12.34');
  });
});

describe('end to end through OAuth', () => {
  const VERIFIER = 'v'.repeat(43);
  const challenge = createHash('sha256').update(VERIFIER).digest('base64url');

  it('registers, authorizes, approves, exchanges, then adds and sees the balance move', async () => {
    const reg = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Claude', redirect_uris: [CALLBACK] })
    });
    const clientId = (await reg.json()).client_id as string;

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: CALLBACK,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'xyz',
      resource
    });
    const authorized = await app.request(`/oauth/authorize?${params}`);
    const request = new URL(authorized.headers.get('location')!).searchParams.get('request')!;

    const approved = await app.request(`/api/oauth/requests/${request}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `afterm_session=${signSession(alice, cookieSecret)}` }
    });
    const code = new URL((await approved.json()).redirect).searchParams.get('code')!;

    const tokens = await app.request('/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: CALLBACK,
        client_id: clientId,
        code_verifier: VERIFIER,
        resource
      }).toString()
    });
    const token = (await tokens.json()).access_token as string;

    const before = await call(token, 'get_balance', { group: 'trip' });
    expect(before.structuredContent.balance).toEqual([]);
    const added = await call(token, 'add_expense', { group: 'trip', title: 'Dinner', amount: '30', currency: 'EUR' });
    expect(added.structuredContent.status).toBe('added');
    const after = await call(token, 'get_balance', { group: 'trip' });
    expect(after.structuredContent.balance).toEqual([{ minor: 1500, currency: 'EUR', text: '15.00 EUR' }]);
    expect(after.content[0].text).toContain('15.00 EUR');
  });
});
