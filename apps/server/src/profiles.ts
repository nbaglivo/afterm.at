import { reportError } from './telemetry/errors.ts';

const GET_PROFILES = 'https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles';
const CHUNK = 25;

/** Avatar URL per DID, for the DIDs that have one. */
export type AvatarLookup = (dids: string[]) => Promise<Record<string, string>>;

/** Display name per DID, for the DIDs that have one. */
export type DisplayNameLookup = (dids: string[]) => Promise<Record<string, string>>;

export type Profiles = { avatars: AvatarLookup; displayNames: DisplayNameLookup };

type Profile = { avatar?: string; displayName?: string };
type Options = { fetch?: typeof globalThis.fetch; timeoutMs?: number; ttlMs?: number; now?: () => number };

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/**
 * Profile pictures and display names from Bluesky's public AppView, which indexes the
 * whole network, both from the same getProfiles answer and cache. Never rejects and never
 * waits past `timeoutMs`: a DID it could not look up just has no profile this time, and
 * is not cached, so the next call tries again.
 */
export function createProfiles({ fetch = globalThis.fetch, timeoutMs = 1500, ttlMs = 600_000, now = Date.now }: Options = {}): Profiles {
  const cache = new Map<string, Profile & { at: number }>();

  async function chunk(dids: string[], signal: AbortSignal) {
    const url = new URL(GET_PROFILES);
    for (const did of dids) url.searchParams.append('actors', did);
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`getProfiles ${res.status}`);
    const profiles = ((await res.json()) as { profiles?: unknown })?.profiles;
    if (!Array.isArray(profiles)) throw new Error('getProfiles: no profiles in the answer');
    const found = new Map<string, Profile>();
    for (const p of profiles)
      if (p && typeof p.did === 'string') found.set(p.did, { avatar: text(p.avatar), displayName: text(p.displayName) });
    const at = now();
    for (const did of dids) cache.set(did, { ...found.get(did), at });
  }

  const fresh = (did: string) => {
    const hit = cache.get(did);
    return hit && now() - hit.at < ttlMs;
  };

  async function lookup(dids: string[]) {
    const missing = [...new Set(dids)].filter((d) => !fresh(d));
    if (!missing.length) return;
    const signal = AbortSignal.timeout(timeoutMs);
    const chunks = Array.from({ length: Math.ceil(missing.length / CHUNK) }, (_, i) => missing.slice(i * CHUNK, (i + 1) * CHUNK));
    const results = await Promise.allSettled(chunks.map((c) => chunk(c, signal)));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) reportError('profile.lookup', failed.reason, undefined, 'warn');
  }

  const field =
    (key: keyof Profile) =>
    async (dids: string[]): Promise<Record<string, string>> => {
      await lookup(dids);
      const out: Record<string, string> = {};
      for (const did of dids) {
        const value = cache.get(did)?.[key];
        if (value && fresh(did)) out[did] = value;
      }
      return out;
    };

  return { avatars: field('avatar'), displayNames: field('displayName') };
}

/** Profile pictures only; see createProfiles. */
export const createAvatarLookup = (options: Options = {}): AvatarLookup => createProfiles(options).avatars;
