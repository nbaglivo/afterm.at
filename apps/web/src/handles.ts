/** One account suggested for the sign-in field. */
export type HandleSuggestion = { did: string; handle: string; displayName?: string; avatar?: string };

export const SUGGEST_LIMIT = 6;

const API = 'https://public.api.bsky.app/xrpc';

/** What to search for, from what was typed: trimmed, without a leading @, or null when under 2 characters. */
export function handleQuery(typed: string): string | null {
  const q = typed.trim().replace(/^@/, '');
  return q.length >= 2 ? q : null;
}

const FULL_HANDLE = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]([a-z0-9-]*[a-z0-9])?$/i;

/**
 * Accounts matching the start of a handle or name, from Bluesky's public AppView,
 * which indexes the whole network. Its search leaves out accounts with no profile
 * record, so a full handle is also looked up directly and put first.
 * Never rejects: any failure is no suggestions.
 */
export async function suggestHandles(query: string, signal?: AbortSignal): Promise<HandleSuggestion[]> {
  const [exact, found] = await Promise.all([
    FULL_HANDLE.test(query) ? profile(query, signal) : null,
    typeahead(query, signal)
  ]);
  if (!exact) return found;
  return [exact, ...found.filter((s) => s.did !== exact.did)].slice(0, SUGGEST_LIMIT);
}

async function typeahead(query: string, signal?: AbortSignal): Promise<HandleSuggestion[]> {
  try {
    const res = await fetch(`${API}/app.bsky.actor.searchActorsTypeahead?q=${encodeURIComponent(query)}&limit=${SUGGEST_LIMIT}`, { signal });
    if (!res.ok) return [];
    const body: unknown = await res.json();
    const actors = (body as { actors?: unknown })?.actors;
    if (!Array.isArray(actors)) return [];
    return actors.flatMap((a) => {
      const s = suggestion(a);
      return s ? [s] : [];
    });
  } catch {
    return [];
  }
}

async function profile(handle: string, signal?: AbortSignal): Promise<HandleSuggestion | null> {
  try {
    const res = await fetch(`${API}/app.bsky.actor.getProfile?actor=${encodeURIComponent(handle)}`, { signal });
    return res.ok ? suggestion(await res.json()) : null;
  } catch {
    return null;
  }
}

function suggestion(a: unknown): HandleSuggestion | null {
  const o = a as { did?: unknown; handle?: unknown; displayName?: unknown; avatar?: unknown } | null;
  return o && typeof o.did === 'string' && typeof o.handle === 'string'
    ? { did: o.did, handle: o.handle, displayName: str(o.displayName), avatar: str(o.avatar) }
    : null;
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
