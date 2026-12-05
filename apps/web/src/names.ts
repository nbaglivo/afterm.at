/** How a DID shows: @handle when known, else a shortened DID. */
export function nameOf(did: string, people: Record<string, string | null | undefined> = {}): string {
  const handle = people[did];
  return handle ? `@${handle}` : `${did.slice(0, 16)}…`;
}

export const groupName = (g: { did: string; handle?: string; displayName?: string }) =>
  g.displayName || (g.handle ? `@${g.handle}` : g.did);
