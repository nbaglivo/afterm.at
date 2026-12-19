import { safeFetchWrap } from '@atproto-labs/fetch-node';

/**
 * OAuth documents are a few kB. The library's zod 3 keeps an issue for every
 * bad array item (GHSA-mrhx-c7xc-m3w5, no fix in 3.x), so a large answer costs
 * over a hundred times its size in memory.
 */
export const OAUTH_MAX_BYTES = 64 * 1024;

/** Token requests use this too: giving up early could lose a rotated refresh token. */
const TIMEOUT_MS = 30_000;

/**
 * The fetch for OAuth clients. Anyone can name the provider to sign in with,
 * so its metadata, PAR and token answers are limited in size and time, and
 * private addresses are refused. Requests with a session's token go through
 * plain fetch: records can be large. Undefined in local development, where
 * providers are on this machine.
 */
export function oauthFetch(publicUrl: string): typeof fetch | undefined {
  if (!publicUrl.startsWith('https:')) return undefined;
  const plain = globalThis.fetch;
  const guarded = safeFetchWrap({
    fetch: plain,
    responseMaxSize: OAUTH_MAX_BYTES,
    timeout: TIMEOUT_MS,
    allowCustomPort: true,
    allowImplicitRedirect: true
  });
  return (input, init) => {
    const headers = init?.headers ? new Headers(init.headers) : input instanceof Request ? input.headers : undefined;
    return headers?.has('authorization') ? plain(input, init) : guarded(input, init);
  };
}
