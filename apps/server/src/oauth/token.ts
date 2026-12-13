import { createHash, timingSafeEqual } from 'node:crypto';
import { type Context, Hono } from 'hono';
import type { Env } from '../routes/app.ts';
import { type OAuthClient, type OAuthStore, type TokenPair, hashToken } from './store.ts';
import { log } from '../telemetry/log.ts';

type TokenError = 'invalid_request' | 'invalid_client' | 'invalid_grant' | 'unsupported_grant_type';
type Form = Record<string, string>;

const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

/** Resource indicators match up to one trailing slash: https://afterm.at/mcp/ is https://afterm.at/mcp. */
export const sameResource = (given: string, expected: string) =>
  (given.endsWith('/') ? given.slice(0, -1) : given) === expected;

const s256 = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

const sameHash = (a: string, b: string) => {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
};

const readForm = async (c: Context<Env>): Promise<Form> => {
  const body = await c.req.parseBody().catch(() => ({}));
  return Object.fromEntries(Object.entries(body).filter((e): e is [string, string] => typeof e[1] === 'string'));
};

const formDecode = (v: string) => decodeURIComponent(v.replace(/\+/g, ' '));

/** client_secret_basic, client_secret_post or none, as the client registered. */
function authenticate(c: Context<Env>, form: Form, store: OAuthStore): OAuthClient | null {
  let id = form.client_id;
  let secret = form.client_secret;
  const header = c.req.header('authorization');
  if (header?.startsWith('Basic ')) {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const cut = decoded.indexOf(':');
    if (cut < 0) return null;
    try {
      const basicId = formDecode(decoded.slice(0, cut));
      if (id !== undefined && id !== basicId) return null;
      id = basicId;
      secret = formDecode(decoded.slice(cut + 1));
    } catch {
      return null;
    }
  }
  const client = id ? store.client(id) : null;
  if (!client) return null;
  if (client.secretHash && !(secret && sameHash(hashToken(secret), client.secretHash))) return null;
  return client;
}

export function tokenRoutes(store: OAuthStore, resource: string): Hono<Env> {
  const app = new Hono<Env>();

  app.post('/oauth/token', async (c) => {
    c.header('Cache-Control', 'no-store');
    c.header('Pragma', 'no-cache');
    const fail = (error: TokenError) => {
      if (error !== 'invalid_client') return c.json({ error }, 400);
      if (c.req.header('authorization')) c.header('WWW-Authenticate', 'Basic realm="oauth"');
      return c.json({ error }, 401);
    };
    const form = await readForm(c);
    const client = authenticate(c, form, store);
    if (!client) return fail('invalid_client');

    if (form.grant_type === 'authorization_code') {
      const { code, redirect_uri, code_verifier } = form;
      if (!code || !redirect_uri || !code_verifier || !VERIFIER.test(code_verifier)) return fail('invalid_request');
      const grant = store.redeemCode(code);
      if (
        !grant ||
        grant.clientId !== client.clientId ||
        grant.redirectUri !== redirect_uri ||
        grant.codeChallenge !== s256(code_verifier) ||
        (form.resource !== undefined && !sameResource(form.resource, grant.resource))
      ) {
        return fail('invalid_grant');
      }
      // Approval made this connection; it is gone if the person disconnected or re-added the assistant since.
      const host = new URL(grant.redirectUri).host;
      const conn = store.connections(grant.user).find((x) => x.clientId === client.clientId && x.redirectHost === host);
      if (!conn) return fail('invalid_grant');
      return tokens(c, store.issueTokens(conn.id, grant.resource, grant.scope));
    }

    if (form.grant_type === 'refresh_token') {
      const refreshToken = form.refresh_token;
      if (!refreshToken) return fail('invalid_request');
      if (form.resource !== undefined && !sameResource(form.resource, resource)) return fail('invalid_grant');
      // As at /oauth/authorize, a scope parameter is ignored: the pair keeps its `expenses` scope.
      const owner = store.tokenOwner(refreshToken);
      const pair = store.refresh(refreshToken, client.clientId);
      if (pair === 'reused') {
        const revoked = store.tokenOwner(refreshToken) === null;
        log.info('oauth.refresh-reuse', { user: owner?.user ?? '-', client: client.clientId, revoked: Boolean(revoked) });
        return fail('invalid_grant');
      }
      return pair ? tokens(c, pair) : fail('invalid_grant');
    }

    return fail(form.grant_type ? 'unsupported_grant_type' : 'invalid_request');
  });

  // RFC 7009: the answer is 200 whether or not anything was revoked.
  app.post('/oauth/revoke', async (c) => {
    const form = await readForm(c);
    const client = authenticate(c, form, store);
    const owner = client && form.token ? store.tokenOwner(form.token) : null;
    if (client && owner && owner.clientId === client.clientId) {
      store.revoke(form.token!, client.clientId);
      log.info('oauth.revoke', { user: owner.user, client: client.clientId });
    }
    return c.body(null, 200);
  });

  return app;
}

const tokens = (c: Context<Env>, pair: TokenPair) =>
  c.json({
    access_token: pair.accessToken,
    token_type: 'Bearer',
    expires_in: pair.expiresIn,
    refresh_token: pair.refreshToken,
    scope: pair.scope
  });
