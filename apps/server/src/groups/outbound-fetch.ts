import { safeFetchWrap } from '@atproto-labs/fetch-node';

const TIMEOUT_MS = 5000;
/** DID documents and group records are a few kB; see OAUTH_MAX_BYTES for why the limit is low. */
const MAX_BYTES = 64 * 1024;

/**
 * The fetch for reaching hosts a person typed in. In production (https) it
 * refuses private addresses and other unsafe targets; local development
 * talks to hosts on this machine, so it is plain fetch with a timeout.
 */
export function outboundFetch(publicUrl: string): { fetch: typeof fetch; guarded: boolean } {
  if (publicUrl.startsWith('https:')) {
    const guarded = safeFetchWrap({
      fetch: globalThis.fetch,
      responseMaxSize: MAX_BYTES,
      timeout: TIMEOUT_MS,
      allowImplicitRedirect: true
    });
    return { fetch: guarded as typeof fetch, guarded: true };
  }
  const timed: typeof fetch = (input, init) =>
    globalThis.fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });
  return { fetch: timed, guarded: false };
}
