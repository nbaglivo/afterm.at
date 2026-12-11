import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCimd, isCimdClientId, registerDcr } from './clients.ts';
import { hashToken } from './store.ts';

const NOW = '2026-12-11T12:00:00.000Z';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const CIMD = 'https://chatgpt.com/oauth/client.json';
const doc = (over: Record<string, unknown> = {}) => ({
  client_id: CIMD,
  client_name: 'ChatGPT',
  redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
  ...over
});
const serving = (body: BodyInit, init: ResponseInit = {}) => vi.fn(async () => new Response(body, init));

afterEach(() => vi.useRealTimers());

describe('registerDcr', () => {
  it('accepts a public client', () => {
    const r = registerDcr({ client_name: 'Claude', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'none' }, NOW);
    expect(r).toMatchObject({ client: { kind: 'dcr', name: 'Claude', redirectUris: [CALLBACK], createdAt: NOW } });
    expect('secret' in r).toBe(false);
    expect(r).toMatchObject({ authMethod: 'none' });
    expect((r as { client: { secretHash?: string } }).client.secretHash).toBeUndefined();
  });

  it.each([
    ['a bidi override', 'Claude\u202E gro.evil', 'Claude gro.evil'],
    ['zero-width characters', 'Cl\u200Baude\u200D', 'Claude'],
    ['control characters', 'Cla\u0000ude\n', 'Claude']
  ])('strips %s from the name', (_label, given, shown) => {
    const r = registerDcr({ client_name: given, redirect_uris: [CALLBACK] }, NOW);
    expect(r).toMatchObject({ client: { name: shown } });
  });

  it('names a client Unnamed assistant when nothing visible is left', () => {
    const r = registerDcr({ client_name: '\u202E\u200B  ', redirect_uris: [CALLBACK] }, NOW);
    expect(r).toMatchObject({ client: { name: 'Unnamed assistant' } });
  });

  it('issues a secret for client_secret_post and keeps only its hash', () => {
    const r = registerDcr({ redirect_uris: [CALLBACK], token_endpoint_auth_method: 'client_secret_post' }, NOW);
    if ('error' in r || !r.secret) throw new Error('expected a secret');
    expect(r.client.secretHash).toBe(hashToken(r.secret));
    expect(r.authMethod).toBe('client_secret_post');
  });

  it('defaults the auth method to none when none is given', () => {
    expect(registerDcr({ redirect_uris: [CALLBACK] }, NOW)).toMatchObject({ authMethod: 'none' });
  });

  it.each([
    ['no redirect URIs', { redirect_uris: [] }],
    ['a missing list', {}],
    ['http on a public host', { redirect_uris: ['http://evil.test/cb'] }],
    ['a fragment', { redirect_uris: [`${CALLBACK}#x`] }],
    ['javascript:', { redirect_uris: ['javascript:alert(1)'] }],
    ['a non-URL', { redirect_uris: ['not a url'] }],
    ['more than 10 URIs', { redirect_uris: Array.from({ length: 11 }, (_, i) => `${CALLBACK}?${i}`) }]
  ])('refuses %s', (_label, body) => {
    expect(registerDcr(body, NOW)).toMatchObject({ error: expect.stringMatching(/^invalid_(client_metadata|redirect_uri)$/) });
  });

  it('refuses a body that is not an object and unknown auth methods', () => {
    expect(registerDcr('x', NOW)).toMatchObject({ error: 'invalid_client_metadata' });
    expect(registerDcr({ redirect_uris: [CALLBACK], token_endpoint_auth_method: 'private_key_jwt' }, NOW)).toMatchObject({
      error: 'invalid_client_metadata'
    });
  });

  it('allows loopback http', () => {
    expect(registerDcr({ redirect_uris: ['http://localhost:3000/cb', 'http://127.0.0.1/cb'] }, NOW)).toHaveProperty('client');
  });

  it('names unnamed clients and cuts long names', () => {
    const unnamed = registerDcr({ redirect_uris: [CALLBACK] }, NOW) as { client: { name: string } };
    expect(unnamed.client.name).toBe('Unnamed assistant');
    const long = registerDcr({ client_name: 'x'.repeat(150), redirect_uris: [CALLBACK] }, NOW) as { client: { name: string } };
    expect(long.client.name).toHaveLength(100);
  });
});

describe('isCimdClientId', () => {
  it('wants https with a path and no fragment', () => {
    expect(isCimdClientId(CIMD)).toBe(true);
    expect(isCimdClientId('https://chatgpt.com')).toBe(false);
    expect(isCimdClientId('https://chatgpt.com/')).toBe(false);
    expect(isCimdClientId('http://chatgpt.com/a')).toBe(false);
    expect(isCimdClientId(`${CIMD}#x`)).toBe(false);
    expect(isCimdClientId('abc123')).toBe(false);
  });
});

describe('fetchCimd', () => {
  it('accepts a matching document and does not follow redirects', async () => {
    const fetch = serving(JSON.stringify(doc()));
    const c = await fetchCimd(CIMD, fetch);
    expect(c).toMatchObject({ clientId: CIMD, kind: 'cimd', name: 'ChatGPT', redirectUris: doc().redirect_uris });
    expect(c?.fetchedAt).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith(CIMD, expect.objectContaining({ redirect: 'manual' }));
  });

  it('refuses a different client_id, bad JSON, bad redirect URIs and oversized bodies', async () => {
    expect(await fetchCimd(CIMD, serving(JSON.stringify(doc({ client_id: 'https://evil.test/x' }))))).toBeNull();
    expect(await fetchCimd(CIMD, serving('<html>'))).toBeNull();
    expect(await fetchCimd(CIMD, serving(JSON.stringify(doc({ redirect_uris: ['http://evil.test/cb'] }))))).toBeNull();
    expect(await fetchCimd(CIMD, serving(JSON.stringify(doc({ pad: 'x'.repeat(70_000) }))))).toBeNull();
  });

  it('refuses redirects and errors', async () => {
    expect(await fetchCimd(CIMD, serving('', { status: 302, headers: { location: 'https://evil.test/' } }))).toBeNull();
    expect(await fetchCimd(CIMD, serving('{}', { status: 500 }))).toBeNull();
    expect(await fetchCimd(CIMD, vi.fn(async () => Promise.reject(new Error('down'))))).toBeNull();
  });

  it('gives up after 5 s', async () => {
    vi.useFakeTimers();
    const p = fetchCimd(CIMD, vi.fn(() => new Promise<Response>(() => {})));
    await vi.advanceTimersByTimeAsync(5001);
    expect(await p).toBeNull();
  });

  it.each([
    'https://localhost/c.json',
    'https://app.localhost/c.json',
    'https://localhost./c.json',
    'https://app.localhost./c.json',
    'https://127.0.0.1/c.json',
    'https://10.0.0.5/c.json',
    'https://172.16.0.1/c.json',
    'https://192.168.1.1/c.json',
    'https://169.254.169.254/c.json',
    'https://[::1]/c.json',
    'https://[fd00::1]/c.json',
    'https://[fe80::1]/c.json'
  ])('does not fetch %s', async (url) => {
    const fetch = serving('{}');
    expect(await fetchCimd(url, fetch)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
