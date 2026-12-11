import { type Context, Hono } from 'hono';
import type { Env } from '../routes/app.ts';
import { registerDcr, resolveClient } from './clients.ts';
import type { OAuthStore } from './store.ts';
import { tokenRoutes } from './token.ts';

export type OAuthDeps = {
  store: OAuthStore;
  issuer: string;
  resource: string;
  webUrl: string;
  fetch?: typeof globalThis.fetch;
};

const MAX_UNAPPROVED_CLIENTS = 1000;
const SCOPES = ['expenses'];
const S256_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

// Shown instead of redirecting: an unknown client or redirect URI must never get a redirect.
const UNKNOWN_CLIENT_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Afterm.at</title></head>
<body><h1>This assistant couldn't be identified</h1>
<p>Its connection request doesn't match how it registered with Afterm.at. Try adding the connector again from the assistant.</p>
</body></html>`;

/** The redirect URI with OAuth response parameters added. */
const withParams = (uri: string, params: Record<string, string | undefined>): string => {
  const url = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
  return url.toString();
};

/** The client_id host of a CIMD client; DCR names are self-declared, so they have none. */
const domainOf = (kind: 'cimd' | 'dcr', clientId: string) => (kind === 'cimd' ? new URL(clientId).host : null);

export function oauthRoutes(deps: OAuthDeps): Hono<Env> {
  const { store, issuer, resource } = deps;
  const app = new Hono<Env>();

  app.get('/.well-known/oauth-authorization-server', (c) =>
    c.json({
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      registration_endpoint: `${issuer}/oauth/register`,
      revocation_endpoint: `${issuer}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      scopes_supported: SCOPES,
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true
    })
  );

  const protectedResource = (c: { json: (v: unknown) => Response }) =>
    c.json({
      resource,
      authorization_servers: [issuer],
      scopes_supported: SCOPES,
      bearer_methods_supported: ['header']
    });
  app.get('/.well-known/oauth-protected-resource/mcp', protectedResource);
  app.get('/.well-known/oauth-protected-resource', protectedResource);

  app.post('/oauth/register', async (c) => {
    c.header('Cache-Control', 'no-store');
    const body: unknown = await c.req.json().catch(() => null);
    const now = new Date().toISOString();
    const reg = registerDcr(body, now);
    if ('error' in reg) return c.json(reg, 400);
    store.pruneClients();
    if (store.unapprovedClientCount() >= MAX_UNAPPROVED_CLIENTS) {
      return c.json({ error: 'temporarily_unavailable', error_description: 'too many pending registrations, try again later' }, 503);
    }
    store.saveClient(reg.client);
    console.log(`oauth register client=${reg.client.clientId} name=${JSON.stringify(reg.client.name)}`);
    return c.json(
      {
        client_id: reg.client.clientId,
        client_name: reg.client.name,
        redirect_uris: reg.client.redirectUris,
        token_endpoint_auth_method: reg.secret ? (body as { token_endpoint_auth_method: string }).token_endpoint_auth_method : 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        ...(reg.secret ? { client_secret: reg.secret } : {})
      },
      201
    );
  });

  app.get('/oauth/authorize', async (c) => {
    // A parameter given more than once is as bad as a missing one.
    const one = (name: string) => {
      const all = c.req.queries(name) ?? [];
      return all.length === 1 ? all[0] : undefined;
    };
    const clientId = one('client_id');
    const redirectUri = one('redirect_uri');
    const client = clientId ? await resolveClient(store, clientId, deps.fetch) : null;
    if (!client || !redirectUri || !client.redirectUris.includes(redirectUri)) {
      c.header('Cache-Control', 'no-store');
      return c.html(UNKNOWN_CLIENT_PAGE, 400);
    }

    const state = one('state');
    const fail = (error: string) => c.redirect(withParams(redirectUri, { error, state, iss: issuer }), 302);
    const responseType = one('response_type');
    if (responseType !== 'code') return fail(responseType ? 'unsupported_response_type' : 'invalid_request');
    const challenge = one('code_challenge');
    if (one('code_challenge_method') !== 'S256' || !challenge || !S256_CHALLENGE.test(challenge)) return fail('invalid_request');
    if ((c.req.queries('state') ?? []).length > 1) return fail('invalid_request');
    const resources = c.req.queries('resource') ?? [];
    if (resources.some((r) => r !== resource)) return fail('invalid_target');
    const scopes = (c.req.queries('scope') ?? []).join(' ').split(' ').filter(Boolean);
    if (!scopes.every((s) => SCOPES.includes(s))) return fail('invalid_scope');

    const req = store.createRequest({ clientId: client.clientId, redirectUri, state, codeChallenge: challenge, resource, scope: 'expenses' });
    return c.redirect(`${deps.webUrl}/authorize?request=${encodeURIComponent(req.id)}`, 302);
  });

  // Behind the /api/* session middleware: c.get('user') is the signed-in person.
  const pending = (c: Context<Env>) => {
    const req = store.request(c.req.param('id') ?? '');
    const client = req && store.client(req.clientId);
    return req && client ? { req, client } : null;
  };
  const notFound = (c: Context<Env>) => c.json({ error: 'NotFound' }, 404);

  app.get('/api/oauth/requests/:id', (c) => {
    const p = pending(c);
    if (!p) return notFound(c);
    return c.json({
      client: {
        name: p.client.name,
        kind: p.client.kind,
        domain: domainOf(p.client.kind, p.client.clientId),
        redirectHost: new URL(p.req.redirectUri).host
      },
      scope: p.req.scope
    });
  });

  app.post('/api/oauth/requests/:id/approve', (c) => {
    c.header('Cache-Control', 'no-store');
    const p = pending(c);
    if (!p) return notFound(c);
    const user = c.get('user');
    const code = store.issueCode(p.req.id, user);
    if (!code) return notFound(c);
    store.connect(user, p.client, p.req.redirectUri);
    console.log(`oauth approve user=${user} client=${p.client.clientId}`);
    return c.json({ redirect: withParams(p.req.redirectUri, { code, state: p.req.state, iss: issuer }) });
  });

  app.post('/api/oauth/requests/:id/deny', (c) => {
    c.header('Cache-Control', 'no-store');
    const p = pending(c);
    if (!p) return notFound(c);
    store.deleteRequest(p.req.id);
    return c.json({ redirect: withParams(p.req.redirectUri, { error: 'access_denied', state: p.req.state, iss: issuer }) });
  });

  app.get('/api/connections', (c) =>
    c.json({
      connections: store.connections(c.get('user')).map((x) => ({
        id: x.id,
        name: x.clientName,
        domain: domainOf(x.clientKind, x.clientId),
        createdAt: x.createdAt,
        lastUsedAt: x.lastUsedAt
      }))
    })
  );

  app.delete('/api/connections/:id', (c) => {
    const user = c.get('user');
    const id = c.req.param('id');
    const conn = store.connections(user).find((x) => x.id === id);
    if (!conn || !store.disconnect(user, id)) return notFound(c);
    console.log(`oauth disconnect user=${user} client=${conn.clientId}`);
    return c.json({ ok: true });
  });

  app.route('/', tokenRoutes(store, resource, SCOPES));

  return app;
}
