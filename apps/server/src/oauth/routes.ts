import { Hono } from 'hono';
import type { Env } from '../routes/app.ts';
import { registerDcr } from './clients.ts';
import type { OAuthStore } from './store.ts';

export type OAuthDeps = {
  store: OAuthStore;
  issuer: string;
  resource: string;
  webUrl: string;
  fetch?: typeof globalThis.fetch;
};

const MAX_UNAPPROVED_CLIENTS = 1000;
const SCOPES = ['expenses'];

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

  return app;
}
