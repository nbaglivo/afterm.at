import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signSession } from '../auth/cookie.ts';
import { HistoryService } from '../history/service.ts';
import { createApp } from '../routes/app.ts';
import { FakeAuth, MemoryHistory, MemoryPreferences, MemoryStorage, FakeFinder } from '../routes/fakes.test-util.ts';
import { SqliteConfirmations } from '../storage/confirmations.ts';
import { openDatabase, SqliteLedger } from '../storage/ledger-db.ts';
import { SqliteWelcome } from '../storage/welcome.ts';
import { SqlitePendingSetup } from '../storage/pending-setup.ts';
import { MigratingLedger } from '../storage/ledger.ts';
import { OAuthStore } from './store.ts';
import { captureLogs } from '../telemetry/testing.test-util.ts';

const issuer = 'https://afterm.at';
const resource = `${issuer}/mcp`;
const WEB = 'https://web.test';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const cookieSecret = 'x'.repeat(32);
const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const VERIFIER = 'v'.repeat(43);
const challenge = (v: string) => createHash('sha256').update(v).digest('base64url');

let clock: number;
let store: OAuthStore;
let fetchMock: ReturnType<typeof vi.fn>;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  clock = Date.now();
  const db = openDatabase(':memory:');
  store = new OAuthStore(db, () => clock);
  const storage = new MemoryStorage();
  fetchMock = vi.fn(async () => new Response('not found', { status: 404 }));
  app = createApp({
    auth: new FakeAuth(),
    finder: new FakeFinder(),
    welcome: new SqliteWelcome(openDatabase(':memory:')),
    pendingSetup: new SqlitePendingSetup(openDatabase(':memory:')),
    storage,
    ledger: new MigratingLedger(new SqliteLedger(db), storage),
    history: new HistoryService(new SqliteConfirmations(db), new MemoryHistory()),
    preferences: new MemoryPreferences(),
    config: { cookieSecret, webUrl: WEB, publicUrl: issuer },
    oauth: { store, issuer, resource, webUrl: WEB, fetch: fetchMock as unknown as typeof fetch }
  });
});
afterEach(() => vi.restoreAllMocks());

const register = (body: unknown) =>
  app.request('/oauth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });

const as = (user: string | null) => {
  const headers = (extra: Record<string, string> = {}) => ({
    ...(user ? { cookie: `afterm_session=${signSession(user, cookieSecret)}` } : {}),
    ...extra
  });
  const json = (method: string) => (path: string) => app.request(path, { method, headers: headers({ 'content-type': 'application/json' }) });
  return { get: (path: string) => app.request(path, { headers: headers() }), post: json('POST'), del: json('DELETE') };
};

const authorizeParams = (clientId: string, over: Record<string, string | undefined> = {}) => {
  const all: Record<string, string | undefined> = {
    response_type: 'code',
    client_id: clientId,
    redirect_uri: CALLBACK,
    code_challenge: challenge(VERIFIER),
    code_challenge_method: 'S256',
    state: 'xyz',
    ...over
  };
  return new URLSearchParams(Object.entries(all).filter((e): e is [string, string] => e[1] !== undefined));
};
const authorize = (clientId: string, over: Record<string, string | undefined> = {}) =>
  app.request(`/oauth/authorize?${authorizeParams(clientId, over)}`);

const location = (res: Response) => new URL(res.headers.get('location')!);
const requestId = (res: Response) => location(res).searchParams.get('request')!;

const token = (form: Record<string, string>, headers: Record<string, string> = {}) =>
  app.request('/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(form).toString()
  });
const exchange = (clientId: string, code: string, extra: Record<string, string> = {}) =>
  token({ grant_type: 'authorization_code', code, redirect_uri: CALLBACK, client_id: clientId, code_verifier: VERIFIER, ...extra });
const refresh = (clientId: string, refreshToken: string) =>
  token({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId });

const newClient = async (extra: Record<string, unknown> = {}) => {
  const body = await (await register({ client_name: 'Claude', redirect_uris: [CALLBACK], ...extra })).json();
  return { clientId: body.client_id as string, secret: body.client_secret as string | undefined };
};

/** Registers (or reuses) a client, authorizes and approves as `user`; returns the code. */
const approved = async (user = alice, clientId?: string) => {
  const id = clientId ?? (await newClient()).clientId;
  const req = requestId(await authorize(id));
  const res = await as(user).post(`/api/oauth/requests/${req}/approve`);
  const redirect = new URL((await res.json()).redirect);
  return { clientId: id, code: redirect.searchParams.get('code')!, redirect };
};

const connected = async (user = alice) => {
  const { clientId, code } = await approved(user);
  const body = await (await exchange(clientId, code)).json();
  return { clientId, accessToken: body.access_token as string, refreshToken: body.refresh_token as string };
};

const expectUnknownClientPage = async (res: Response) => {
  expect(res.status).toBe(400);
  expect(res.headers.get('location')).toBeNull();
  expect(res.headers.get('content-type')).toContain('text/html');
  expect(await res.text()).toContain("This assistant couldn't be identified");
};

const expectErrorRedirect = (res: Response, error: string) => {
  expect(res.status).toBe(302);
  const url = location(res);
  expect(url.origin + url.pathname).toBe(CALLBACK);
  expect(url.searchParams.get('error')).toBe(error);
  expect(url.searchParams.get('state')).toBe('xyz');
  expect(url.searchParams.get('iss')).toBe(issuer);
};

describe('metadata', () => {
  it('describes the authorization server', async () => {
    const res = await app.request('/.well-known/oauth-authorization-server');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      registration_endpoint: `${issuer}/oauth/register`,
      revocation_endpoint: `${issuer}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      scopes_supported: ['expenses'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true
    });
  });

  it.each(['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource'])(
    'describes the resource at %s',
    async (path) => {
      const res = await app.request(path);
      expect(await res.json()).toEqual({
        resource: `${issuer}/mcp`,
        authorization_servers: [issuer],
        scopes_supported: ['expenses'],
        bearer_methods_supported: ['header']
      });
    }
  );
});

describe('POST /oauth/register', () => {
  it('registers a public client', async () => {
    const logs = captureLogs();
    const res = await register({ client_name: 'Claude', redirect_uris: [CALLBACK] });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ client_name: 'Claude', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'none' });
    expect(body.client_secret).toBeUndefined();
    expect(body.client_secret_expires_at).toBeUndefined();
    expect(Number.isInteger(body.client_id_issued_at)).toBe(true);
    expect(Math.abs(body.client_id_issued_at - Date.now() / 1000)).toBeLessThan(5);
    expect(store.client(body.client_id)).toMatchObject({ kind: 'dcr', name: 'Claude' });
    const line = logs.text();
    logs.restore();
    expect(line).toContain(body.client_id);
    expect(line).toContain('Claude');
    expect(line).not.toContain(CALLBACK);
  });

  it('returns a secret when asked for one', async () => {
    const res = await register({ redirect_uris: [CALLBACK], token_endpoint_auth_method: 'client_secret_basic' });
    const body = await res.json();
    expect(res.status).toBe(201);
    expect(body.token_endpoint_auth_method).toBe('client_secret_basic');
    expect(typeof body.client_secret).toBe('string');
    expect(body.client_secret_expires_at).toBe(0);
    expect(Number.isInteger(body.client_id_issued_at)).toBe(true);
    expect(store.client(body.client_id)?.secretHash).toBeDefined();
    expect(JSON.stringify(store.client(body.client_id))).not.toContain(body.client_secret);
  });

  it('answers 400 for invalid metadata', async () => {
    const res = await register({ redirect_uris: ['http://evil.test/cb'] });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_redirect_uri', error_description: expect.any(String) });
    const bad = await app.request('/oauth/register', { method: 'POST', body: 'nope' });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: 'invalid_client_metadata' });
  });

  it('answers 503 with 1000 unapproved clients', async () => {
    for (let i = 0; i < 1000; i++) {
      store.saveClient({ clientId: `c${i}`, kind: 'dcr', name: 'x', redirectUris: [CALLBACK], createdAt: new Date().toISOString() });
    }
    expect((await register({ redirect_uris: [CALLBACK] })).status).toBe(503);
  });
});

describe('full flow', () => {
  it('authorizes and shows the pending request to the signed-in user', async () => {
    const { clientId } = await newClient();
    const res = await authorize(clientId);
    expect(res.status).toBe(302);
    expect(location(res).origin + location(res).pathname).toBe(`${WEB}/authorize`);
    const view = await as(alice).get(`/api/oauth/requests/${requestId(res)}`);
    expect(view.status).toBe(200);
    expect(await view.json()).toEqual({
      client: { name: 'Claude', kind: 'dcr', domain: null, redirectHost: 'claude.ai' },
      scope: 'expenses'
    });
  });

  it('approves with a code, the same state and the issuer', async () => {
    const { redirect, code } = await approved();
    expect(redirect.origin + redirect.pathname).toBe(CALLBACK);
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(redirect.searchParams.get('state')).toBe('xyz');
    expect(redirect.searchParams.get('iss')).toBe(issuer);
  });

  it('answers approve and deny with no-store, as they carry a live code', async () => {
    const { clientId } = await newClient();
    const approve = await as(alice).post(`/api/oauth/requests/${requestId(await authorize(clientId))}/approve`);
    expect(approve.status).toBe(200);
    expect(approve.headers.get('cache-control')).toBe('no-store');
    const deny = await as(alice).post(`/api/oauth/requests/${requestId(await authorize(clientId))}/deny`);
    expect(deny.status).toBe(200);
    expect(deny.headers.get('cache-control')).toBe('no-store');
  });

  it('exchanges the code for tokens that verify as alice', async () => {
    const { clientId, code } = await approved();
    const res = await exchange(clientId, code);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body).toEqual({
      access_token: expect.any(String),
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: expect.any(String),
      scope: 'expenses'
    });
    expect(store.verifyAccess(body.access_token)).toMatchObject({ user: alice, clientId, resource, scope: 'expenses' });
  });

  it('defaults a missing resource and scope, and accepts the right ones', async () => {
    const { clientId } = await newClient();
    const res = await authorize(clientId, { resource, scope: 'expenses' });
    expect(res.status).toBe(302);
    expect(store.request(requestId(res))).toMatchObject({ resource, scope: 'expenses' });
    expect(store.request(requestId(await authorize(clientId)))).toMatchObject({ resource, scope: 'expenses' });
  });

  it('shows the domain of a CIMD client', async () => {
    const clientId = 'https://assistant.example/client.json';
    fetchMock.mockResolvedValueOnce(
      Response.json({ client_id: clientId, client_name: 'Example', redirect_uris: ['https://assistant.example/cb'] })
    );
    const res = await authorize(clientId, { redirect_uri: 'https://assistant.example/cb' });
    expect(res.status).toBe(302);
    const view = await (await as(alice).get(`/api/oauth/requests/${requestId(res)}`)).json();
    expect(view.client).toEqual({ name: 'Example', kind: 'cimd', domain: 'assistant.example', redirectHost: 'assistant.example' });
  });

  it('answers 404 for an unknown request', async () => {
    const res = await as(alice).get('/api/oauth/requests/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'NotFound' });
  });
});

describe('PKCE', () => {
  it('refuses the wrong verifier', async () => {
    const { clientId, code } = await approved();
    const res = await exchange(clientId, code, { code_verifier: 'w'.repeat(43) });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('redirects with invalid_request for the plain method', async () => {
    const { clientId } = await newClient();
    expectErrorRedirect(await authorize(clientId, { code_challenge_method: 'plain', code_challenge: VERIFIER }), 'invalid_request');
  });

  it('redirects with invalid_request for a missing challenge', async () => {
    const { clientId } = await newClient();
    expectErrorRedirect(await authorize(clientId, { code_challenge: undefined }), 'invalid_request');
    expectErrorRedirect(await authorize(clientId, { code_challenge_method: undefined }), 'invalid_request');
  });
});

describe('exactness', () => {
  it('shows an error page, without redirecting, for an unregistered redirect_uri', async () => {
    const { clientId } = await newClient();
    await expectUnknownClientPage(await authorize(clientId, { redirect_uri: 'https://evil.test/cb' }));
    await expectUnknownClientPage(await authorize(clientId, { redirect_uri: `${CALLBACK}/` }));
    await expectUnknownClientPage(await authorize(clientId, { redirect_uri: undefined }));
  });

  it('shows an error page for an unknown client', async () => {
    await expectUnknownClientPage(await authorize('nobody'));
    await expectUnknownClientPage(await authorize(''));
  });

  it('shows an error page, without fetching, for a CIMD client_id at a private address', async () => {
    await expectUnknownClientPage(await authorize('https://10.0.0.5/c.json'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a token request whose redirect_uri differs', async () => {
    const { clientId, code } = await approved();
    const res = await exchange(clientId, code, { redirect_uri: `${CALLBACK}?x=1` });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('refuses a token request for another resource', async () => {
    const { clientId, code } = await approved();
    expect(await (await exchange(clientId, code, { resource: 'https://evil.test/mcp' })).json()).toMatchObject({
      error: 'invalid_grant'
    });
  });

  it('redirects with invalid_target for another resource', async () => {
    const { clientId } = await newClient();
    expectErrorRedirect(await authorize(clientId, { resource: 'https://evil.test/mcp' }), 'invalid_target');
  });

  it('ignores scopes it does not know and issues expenses', async () => {
    const { clientId } = await newClient();
    for (const scope of ['expenses offline_access', 'admin', 'openid profile']) {
      const res = await authorize(clientId, { scope });
      expect(location(res).origin + location(res).pathname).toBe(`${WEB}/authorize`);
      expect(store.request(requestId(res))).toMatchObject({ scope: 'expenses' });
    }
  });

  it('issues tokens for expenses after a request for expenses offline_access', async () => {
    const { clientId } = await newClient();
    const req = requestId(await authorize(clientId, { scope: 'expenses offline_access' }));
    const code = new URL((await (await as(alice).post(`/api/oauth/requests/${req}/approve`)).json()).redirect).searchParams.get('code')!;
    const body = await (await exchange(clientId, code)).json();
    expect(body.scope).toBe('expenses');
    const next = await (await token({ grant_type: 'refresh_token', refresh_token: body.refresh_token, client_id: clientId, scope: 'expenses offline_access' })).json();
    expect(next).toMatchObject({ token_type: 'Bearer', scope: 'expenses' });
  });

  it('accepts the resource with a trailing slash at authorize, token and refresh', async () => {
    const { clientId } = await newClient();
    const res = await authorize(clientId, { resource: `${resource}/` });
    expect(location(res).origin + location(res).pathname).toBe(`${WEB}/authorize`);
    expect(store.request(requestId(res))).toMatchObject({ resource });
    const code = new URL((await (await as(alice).post(`/api/oauth/requests/${requestId(res)}/approve`)).json()).redirect).searchParams.get('code')!;
    const tokens = await exchange(clientId, code, { resource: `${resource}/` });
    expect(tokens.status).toBe(200);
    const body = await tokens.json();
    expect(store.verifyAccess(body.access_token)).toMatchObject({ resource });
    const next = await token({ grant_type: 'refresh_token', refresh_token: body.refresh_token, client_id: clientId, resource: `${resource}/` });
    expect(next.status).toBe(200);
  });

  it('still refuses other resource spellings', async () => {
    const { clientId } = await newClient();
    expectErrorRedirect(await authorize(clientId, { resource: `${resource}//` }), 'invalid_target');
    expectErrorRedirect(await authorize(clientId, { resource: `${resource}/x` }), 'invalid_target');
    const first = await connected();
    const res = await token({ grant_type: 'refresh_token', refresh_token: first.refreshToken, client_id: first.clientId, resource: `${issuer}/` });
    expect(await res.json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('redirects with unsupported_response_type for another response type', async () => {
    const { clientId } = await newClient();
    expectErrorRedirect(await authorize(clientId, { response_type: 'token' }), 'unsupported_response_type');
  });

  it('refuses a code issued to another client', async () => {
    const { code } = await approved();
    const other = await newClient();
    expect(await (await exchange(other.clientId, code)).json()).toMatchObject({ error: 'invalid_grant' });
  });
});

describe('codes', () => {
  it('refuses a second exchange of the same code', async () => {
    const { clientId, code } = await approved();
    expect((await exchange(clientId, code)).status).toBe(200);
    const again = await exchange(clientId, code);
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('refuses an expired code', async () => {
    const { clientId, code } = await approved();
    clock += 301 * 1000;
    expect(await (await exchange(clientId, code)).json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('refuses unsupported and missing grant types', async () => {
    const { clientId } = await newClient();
    expect(await (await token({ grant_type: 'password', client_id: clientId })).json()).toMatchObject({
      error: 'unsupported_grant_type'
    });
    expect(await (await token({ client_id: clientId })).json()).toMatchObject({ error: 'invalid_request' });
  });

  it('refuses a request without the code fields', async () => {
    const { clientId } = await newClient();
    const res = await token({ grant_type: 'authorization_code', client_id: clientId });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
  });
});

describe('client secrets', () => {
  const secretFlow = async (method: string) => {
    const { clientId, secret } = await newClient({ token_endpoint_auth_method: method });
    const { code } = await approved(alice, clientId);
    return { clientId, secret: secret!, code };
  };

  it('refuses a client_secret_post client without its secret, and accepts it with', async () => {
    const { clientId, secret, code } = await secretFlow('client_secret_post');
    const without = await exchange(clientId, code);
    expect(without.status).toBe(401);
    expect(await without.json()).toMatchObject({ error: 'invalid_client' });
    const wrong = await exchange(clientId, code, { client_secret: 'nope' });
    expect(await wrong.json()).toMatchObject({ error: 'invalid_client' });
    const ok = await exchange(clientId, code, { client_secret: secret });
    expect(ok.status).toBe(200);
  });

  it('accepts client_secret_basic', async () => {
    const { clientId, secret, code } = await secretFlow('client_secret_basic');
    const basic = Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(secret)}`).toString('base64');
    const res = await token(
      { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, code_verifier: VERIFIER },
      { authorization: `Basic ${basic}` }
    );
    expect(res.status).toBe(200);
  });

  it('refuses an unknown client', async () => {
    const res = await exchange('nobody', 'code');
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: 'invalid_client' });
  });
});

describe('refresh', () => {
  it('rotates the pair', async () => {
    const first = await connected();
    const res = await refresh(first.clientId, first.refreshToken);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'expenses' });
    expect(body.refresh_token).not.toBe(first.refreshToken);
    expect(store.verifyAccess(body.access_token)?.user).toBe(alice);
  });

  it('refuses reuse within the 30 s grace but keeps the connection and the new pair', async () => {
    const first = await connected();
    const next = await (await refresh(first.clientId, first.refreshToken)).json();
    clock += 10 * 1000;
    const reuse = await refresh(first.clientId, first.refreshToken);
    expect(reuse.status).toBe(400);
    expect(await reuse.json()).toMatchObject({ error: 'invalid_grant' });
    expect(store.verifyAccess(next.access_token)?.user).toBe(alice);
    expect((await (await as(alice).get('/api/connections')).json()).connections).toHaveLength(1);
    expect((await refresh(first.clientId, next.refresh_token)).status).toBe(200);
  });

  it('refuses reuse after 31 s and drops the connection', async () => {
    const first = await connected();
    const next = await (await refresh(first.clientId, first.refreshToken)).json();
    clock += 31 * 1000;
    const reuse = await refresh(first.clientId, first.refreshToken);
    expect(reuse.status).toBe(400);
    expect(await reuse.json()).toMatchObject({ error: 'invalid_grant' });
    expect(store.verifyAccess(next.access_token)).toBeNull();
    expect(await (await as(alice).get('/api/connections')).json()).toEqual({ connections: [] });
  });

  it('refuses an unknown refresh token and one from another client', async () => {
    const first = await connected();
    const other = await newClient();
    expect(await (await refresh(other.clientId, first.refreshToken)).json()).toMatchObject({ error: 'invalid_grant' });
    expect(await (await refresh(first.clientId, 'nope')).json()).toMatchObject({ error: 'invalid_grant' });
  });
});

describe('re-adding the connector', () => {
  it('keeps one connection and stops the old tokens', async () => {
    const old = await connected();
    const fresh = await connected();
    expect(fresh.clientId).not.toBe(old.clientId);
    const { connections } = await (await as(alice).get('/api/connections')).json();
    expect(connections).toHaveLength(1);
    expect(store.verifyAccess(old.accessToken)).toBeNull();
    expect(store.verifyAccess(fresh.accessToken)?.user).toBe(alice);
    expect(await (await refresh(old.clientId, old.refreshToken)).json()).toMatchObject({ error: 'invalid_grant' });
  });
});

describe('deny', () => {
  it('redirects with access_denied and drops the request', async () => {
    const { clientId } = await newClient();
    const req = requestId(await authorize(clientId));
    const res = await as(alice).post(`/api/oauth/requests/${req}/deny`);
    expect(res.status).toBe(200);
    const redirect = new URL((await res.json()).redirect);
    expect(redirect.origin + redirect.pathname).toBe(CALLBACK);
    expect(redirect.searchParams.get('error')).toBe('access_denied');
    expect(redirect.searchParams.get('state')).toBe('xyz');
    expect(redirect.searchParams.get('iss')).toBe(issuer);
    const approve = await as(alice).post(`/api/oauth/requests/${req}/approve`);
    expect(approve.status).toBe(404);
    expect(await approve.json()).toEqual({ error: 'NotFound' });
  });
});

describe('signed out', () => {
  it('needs a session for the approval API', async () => {
    const { clientId } = await newClient();
    const req = requestId(await authorize(clientId));
    const res = await as(null).get(`/api/oauth/requests/${req}`);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'AuthRequired' });
    expect((await as(null).post(`/api/oauth/requests/${req}/approve`)).status).toBe(401);
    expect((await as(null).get('/api/connections')).status).toBe(401);
  });
});

const revoke = (form: Record<string, string>) =>
  app.request('/oauth/revoke', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString()
  });

describe('revoke', () => {
  it('drops the connection for the refresh token and always answers 200', async () => {
    const { clientId, refreshToken } = await connected();
    const res = await revoke({ token: refreshToken, client_id: clientId });
    expect(res.status).toBe(200);
    expect(await (await as(alice).get('/api/connections')).json()).toEqual({ connections: [] });
    expect((await revoke({ token: 'nope', client_id: 'nobody' })).status).toBe(200);
    expect((await revoke({})).status).toBe(200);
  });

  it("leaves another client's token alone", async () => {
    const { accessToken } = await connected();
    const other = await newClient();
    expect((await revoke({ token: accessToken, client_id: other.clientId })).status).toBe(200);
    expect(store.verifyAccess(accessToken)?.user).toBe(alice);
  });
});

describe('connections', () => {
  it('lists the connection', async () => {
    await connected();
    const { connections } = await (await as(alice).get('/api/connections')).json();
    expect(connections).toEqual([
      { id: expect.any(String), name: 'Claude', domain: null, createdAt: expect.any(String), lastUsedAt: null }
    ]);
    expect(await (await as(bob).get('/api/connections')).json()).toEqual({ connections: [] });
  });

  it("answers 404 when bob deletes alice's connection", async () => {
    const { accessToken } = await connected();
    const [conn] = (await (await as(alice).get('/api/connections')).json()).connections;
    const res = await as(bob).del(`/api/connections/${conn.id}`);
    expect(res.status).toBe(404);
    expect(store.verifyAccess(accessToken)?.user).toBe(alice);
    const own = await as(alice).del(`/api/connections/${conn.id}`);
    expect(await own.json()).toEqual({ ok: true });
    expect(store.verifyAccess(accessToken)).toBeNull();
  });
});

describe('logs', () => {
  it('log approve, reuse and revoke with user and client, and no tokens', async () => {
    const logs = captureLogs();
    const { clientId, code } = await approved();
    const pair = await (await exchange(clientId, code)).json();
    const next = await (await refresh(clientId, pair.refresh_token)).json();
    clock += 31 * 1000;
    await refresh(clientId, pair.refresh_token);
    const again = await connected();
    await revoke({ token: again.accessToken, client_id: again.clientId });
    const entries = logs.entries();
    const all = logs.text();
    logs.restore();
    const one = (event: string, client: string) => {
      const found = entries.filter((l) => l.event === `oauth.${event}` && l.client === client);
      expect(found, event).toHaveLength(1);
      expect(found[0]!.user).toBe(alice);
    };
    one('approve', clientId);
    one('refresh-reuse', clientId);
    one('revoke', again.clientId);
    const secrets = [code, pair.access_token, pair.refresh_token, next.access_token, next.refresh_token, again.accessToken, again.refreshToken];
    for (const s of secrets) expect(all).not.toContain(s);
  });
});
