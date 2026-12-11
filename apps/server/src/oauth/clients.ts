import { randomBytes } from 'node:crypto';
import { type OAuthClient, type OAuthStore, hashToken } from './store.ts';

export type ClientError = {
  error: 'invalid_client_metadata' | 'invalid_redirect_uri';
  error_description: string;
};

const MAX_REDIRECT_URIS = 10;
const MAX_NAME = 100;
const CIMD_MAX_BYTES = 64 * 1024;
const CIMD_TIMEOUT_MS = 5000;
const CIMD_MAX_AGE_MS = 24 * 3600 * 1000;
export const AUTH_METHODS = ['none', 'client_secret_post', 'client_secret_basic'] as const;

const fail = (error: ClientError['error'], error_description: string): ClientError => ({ error, error_description });

/** https, or http on a loopback host; no fragment. */
const isRedirectUri = (v: unknown): boolean => {
  if (typeof v !== 'string') return false;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return false;
  }
  if (u.hash || v.includes('#')) return false;
  if (u.protocol === 'https:') return true;
  return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
};

const checkRedirects = (uris: unknown): string[] | ClientError => {
  if (!Array.isArray(uris) || uris.length === 0) return fail('invalid_redirect_uri', 'redirect_uris must list at least one URI');
  if (uris.length > MAX_REDIRECT_URIS) return fail('invalid_client_metadata', `at most ${MAX_REDIRECT_URIS} redirect_uris`);
  if (!uris.every(isRedirectUri)) {
    return fail('invalid_redirect_uri', 'redirect_uris must be https, or http on localhost, with no fragment');
  }
  return uris as string[];
};

const cleanName = (v: unknown, fallback: string): string => {
  const name = typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, MAX_NAME) : '';
  return name || fallback;
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export type AuthMethod = (typeof AUTH_METHODS)[number];

export function registerDcr(
  body: unknown,
  now: string
): { client: OAuthClient; authMethod: AuthMethod; secret?: string } | ClientError {
  if (!isObject(body)) return fail('invalid_client_metadata', 'expected a JSON object');
  const uris = checkRedirects(body.redirect_uris);
  if (!Array.isArray(uris)) return uris;
  const method = body.token_endpoint_auth_method ?? 'none';
  if (!AUTH_METHODS.includes(method as AuthMethod)) {
    return fail('invalid_client_metadata', 'unsupported token_endpoint_auth_method');
  }
  const secret = method === 'none' ? undefined : randomBytes(32).toString('base64url');
  const client: OAuthClient = {
    clientId: randomBytes(16).toString('base64url'),
    kind: 'dcr',
    name: cleanName(body.client_name, 'Unnamed assistant'),
    redirectUris: uris,
    ...(secret ? { secretHash: hashToken(secret) } : {}),
    createdAt: now
  };
  const authMethod = method as AuthMethod;
  return secret ? { client, authMethod, secret } : { client, authMethod };
}

/** A client id that is a URL to a metadata document: https, with a path, no fragment. */
export function isCimdClientId(clientId: string): boolean {
  let u: URL;
  try {
    u = new URL(clientId);
  } catch {
    return false;
  }
  return u.protocol === 'https:' && u.pathname.length > 1 && !u.hash && !clientId.includes('#');
}

const isPrivateIPv4 = (h: string): boolean => {
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
};

/** IP literals and localhost names only; DNS is not resolved. */
const isPrivateHost = (hostname: string): boolean => {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (h.startsWith('[')) {
    const v6 = h.slice(1, -1);
    return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith('::ffff:');
  }
  return isPrivateIPv4(h);
};

const readLimited = async (res: Response, limit: number): Promise<string | null> => {
  if (!res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
};

export async function fetchCimd(clientId: string, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<OAuthClient | null> {
  if (!isCimdClientId(clientId) || isPrivateHost(new URL(clientId).hostname)) return null;
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve(null);
    }, CIMD_TIMEOUT_MS);
  });
  const load = async (): Promise<OAuthClient | null> => {
    const res = await fetch(clientId, { redirect: 'manual', signal: abort.signal, headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    const text = await readLimited(res, CIMD_MAX_BYTES);
    if (text === null) return null;
    const doc: unknown = JSON.parse(text);
    if (!isObject(doc) || doc.client_id !== clientId) return null;
    const uris = checkRedirects(doc.redirect_uris);
    if (!Array.isArray(uris)) return null;
    const now = new Date().toISOString();
    return {
      clientId,
      kind: 'cimd',
      name: cleanName(doc.client_name, new URL(clientId).hostname),
      redirectUris: uris,
      createdAt: now,
      fetchedAt: now
    };
  };
  try {
    return await Promise.race([load(), timeout]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Stored client, a fresh CIMD fetch when missing or fetched more than 24 h ago, or null. */
export async function resolveClient(
  store: OAuthStore,
  clientId: string,
  fetch: typeof globalThis.fetch = globalThis.fetch
): Promise<OAuthClient | null> {
  const stored = store.client(clientId);
  if (stored?.kind === 'dcr') return stored;
  if (stored?.fetchedAt && Date.now() - Date.parse(stored.fetchedAt) <= CIMD_MAX_AGE_MS) return stored;
  const fresh = await fetchCimd(clientId, fetch);
  if (fresh) store.saveClient(fresh);
  return fresh;
}
