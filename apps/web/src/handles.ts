/** One account suggested for the sign-in field. */
export type HandleSuggestion = { did: string; handle: string; displayName?: string; avatar?: string };

export const SUGGEST_LIMIT = 6;

const TYPEAHEAD = 'https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead';

/** What to search for, from what was typed: trimmed, without a leading @, or null when under 2 characters. */
export function handleQuery(typed: string): string | null {
  const q = typed.trim().replace(/^@/, '');
  return q.length >= 2 ? q : null;
}

/**
 * Accounts matching the start of a handle or name, from Bluesky's public AppView,
 * which indexes the whole network. Never rejects: any failure is no suggestions.
 */
export async function suggestHandles(query: string, signal?: AbortSignal): Promise<HandleSuggestion[]> {
  try {
    const res = await fetch(`${TYPEAHEAD}?q=${encodeURIComponent(query)}&limit=${SUGGEST_LIMIT}`, { signal });
    if (!res.ok) return [];
    const body: unknown = await res.json();
    const actors = (body as { actors?: unknown })?.actors;
    if (!Array.isArray(actors)) return [];
    return actors.flatMap((a) =>
      a && typeof a.did === 'string' && typeof a.handle === 'string'
        ? [{ did: a.did, handle: a.handle, displayName: str(a.displayName), avatar: str(a.avatar) }]
        : []
    );
  } catch {
    return [];
  }
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
