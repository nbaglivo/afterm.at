const FROM = ['groups', 'welcome-find', 'welcome-add'] as const;

/** Where a group sign-in started, and returns to: Manage groups or a step of the welcome screen. */
export type From = (typeof FROM)[number];

export const isFrom = (v: unknown): v is From => FROM.includes(v as From);

/** `setup` marks the retry of a new group whose sign-in was not finished: it still needs its first setup. */
export type AppState =
  | { kind: 'login'; nonce: string }
  | { kind: 'create'; user: string; group?: string; from?: From }
  | { kind: 'connect'; user: string; group?: string; from?: From; setup?: true };

export function encodeState(state: AppState): string {
  return JSON.stringify(state);
}

export function decodeState(raw: string | null | undefined): AppState {
  const parsed = raw ? JSON.parse(raw) : null;
  if (parsed?.kind === 'login' && typeof parsed.nonce === 'string') return { kind: 'login', nonce: parsed.nonce };
  if ((parsed?.kind === 'create' || parsed?.kind === 'connect') && typeof parsed.user === 'string') {
    // Sign-ins started before Manage groups existed say `home`.
    const from = parsed.from === 'home' ? 'groups' : parsed.from;
    const started = {
      user: parsed.user,
      ...(typeof parsed.group === 'string' ? { group: parsed.group } : {}),
      ...(isFrom(from) ? { from } : {})
    };
    if (parsed.kind === 'create') return { kind: 'create', ...started };
    return { kind: 'connect', ...started, ...(parsed.setup === true ? { setup: true as const } : {}) };
  }
  throw new Error('Invalid OAuth state');
}

/**
 * The host names the member who approved a group session beside its tokens.
 * A per-user group session must be approved by that same user, or the
 * backend would act with someone else's roles.
 */
export function checkApprover(user: string, approver: string | undefined): void {
  if (!approver) throw new Error('The group host did not say who approved the session');
  if (approver !== user) throw new Error('The group session was approved by another account');
}
