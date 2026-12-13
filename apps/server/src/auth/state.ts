export type AppState =
  | { kind: 'login'; nonce: string }
  | { kind: 'create'; user: string }
  | { kind: 'connect'; user: string; group?: string; from?: 'home' };

export function encodeState(state: AppState): string {
  return JSON.stringify(state);
}

export function decodeState(raw: string | null | undefined): AppState {
  const parsed = raw ? JSON.parse(raw) : null;
  if (parsed?.kind === 'login' && typeof parsed.nonce === 'string') return { kind: 'login', nonce: parsed.nonce };
  if ((parsed?.kind === 'create' || parsed?.kind === 'connect') && typeof parsed.user === 'string') {
    if (parsed.kind === 'connect') {
      return {
        kind: 'connect',
        user: parsed.user,
        ...(typeof parsed.group === 'string' ? { group: parsed.group } : {}),
        ...(parsed.from === 'home' ? { from: 'home' as const } : {})
      };
    }
    return { kind: 'create', user: parsed.user };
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
