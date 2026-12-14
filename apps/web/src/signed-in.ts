// index.html reads the same key before any script loads: keep the two in step.
const KEY = 'afterm.signedIn';

/**
 * Whether this browser had a session last time the app checked. It decides
 * what paints while /api/me runs: the app's frame, or nothing.
 */
export const signedInHint = {
  get(): boolean {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  },
  set(signedIn: boolean) {
    try {
      if (signedIn) localStorage.setItem(KEY, '1');
      else localStorage.removeItem(KEY);
    } catch {}
  }
};
