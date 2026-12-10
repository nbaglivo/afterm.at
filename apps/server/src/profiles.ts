const GET_PROFILES = 'https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles';
const CHUNK = 25;

/** Avatar URL per DID, for the DIDs that have one. */
export type AvatarLookup = (dids: string[]) => Promise<Record<string, string>>;

/**
 * Profile pictures from Bluesky's public AppView, which indexes the whole network.
 * Never rejects and never waits past `timeoutMs`: a DID it could not look up just has
 * no avatar this time, and is not cached, so the next call tries again.
 */
export function createAvatarLookup({
  fetch = globalThis.fetch,
  timeoutMs = 1500,
  ttlMs = 600_000,
  now = Date.now
}: { fetch?: typeof globalThis.fetch; timeoutMs?: number; ttlMs?: number; now?: () => number } = {}): AvatarLookup {
  const cache = new Map<string, { avatar?: string; at: number }>();

  async function chunk(dids: string[], signal: AbortSignal) {
    const url = new URL(GET_PROFILES);
    for (const did of dids) url.searchParams.append('actors', did);
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`getProfiles ${res.status}`);
    const profiles = ((await res.json()) as { profiles?: unknown })?.profiles;
    if (!Array.isArray(profiles)) throw new Error('getProfiles: no profiles in the answer');
    const found = new Map<string, string>();
    for (const p of profiles)
      if (p && typeof p.did === 'string' && typeof p.avatar === 'string' && p.avatar) found.set(p.did, p.avatar);
    const at = now();
    for (const did of dids) cache.set(did, { avatar: found.get(did), at });
  }

  return async (dids) => {
    const fresh = (did: string) => {
      const hit = cache.get(did);
      return hit && now() - hit.at < ttlMs;
    };
    const missing = [...new Set(dids)].filter((d) => !fresh(d));
    if (missing.length) {
      const signal = AbortSignal.timeout(timeoutMs);
      const chunks = Array.from({ length: Math.ceil(missing.length / CHUNK) }, (_, i) => missing.slice(i * CHUNK, (i + 1) * CHUNK));
      const results = await Promise.allSettled(chunks.map((c) => chunk(c, signal)));
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (failed) console.warn(`avatar lookup: ${(failed.reason as Error)?.message ?? failed.reason}`);
    }
    const out: Record<string, string> = {};
    for (const did of dids) {
      const avatar = cache.get(did)?.avatar;
      if (avatar && fresh(did)) out[did] = avatar;
    }
    return out;
  };
}
