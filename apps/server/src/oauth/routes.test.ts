import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../storage/ledger-db.ts';
import { oauthRoutes } from './routes.ts';
import { OAuthStore } from './store.ts';

const issuer = 'https://afterm.at';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

let store: OAuthStore;
let app: Hono;

beforeEach(() => {
  store = new OAuthStore(openDatabase(':memory:'));
  app = new Hono();
  app.route('/', oauthRoutes({ store, issuer, resource: `${issuer}/mcp`, webUrl: issuer }));
});
afterEach(() => vi.restoreAllMocks());

const register = (body: unknown) =>
  app.request('/oauth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });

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
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const res = await register({ client_name: 'Claude', redirect_uris: [CALLBACK] });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ client_name: 'Claude', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'none' });
    expect(body.client_secret).toBeUndefined();
    expect(store.client(body.client_id)).toMatchObject({ kind: 'dcr', name: 'Claude' });
    const line = log.mock.calls.map((c) => c.join(' ')).join('\n');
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
