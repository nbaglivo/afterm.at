import { useEffect, useRef, useState } from 'react';
import { type From, api, go } from './api.ts';

const CONNECTING = 'afterm.connecting';

/**
 * The group this tab sent to its host's sign-in, so a page only tells the outcome of a sign-in it
 * started: a crafted link can't make it name another host. Read without clearing, then cleared.
 */
export const connecting = {
  get(): string | null {
    try {
      return sessionStorage.getItem(CONNECTING);
    } catch {
      return null;
    }
  },
  set(group: string) {
    try {
      sessionStorage.setItem(CONNECTING, group);
    } catch {
      // No storage: the page tells the outcome in a plain banner.
    }
  },
  clear() {
    try {
      sessionStorage.removeItem(CONNECTING);
    } catch {
      // Nothing kept.
    }
  }
};

/**
 * What the address says about a group sign-in that came back: the group it connected, or the one it didn't.
 * Each is there only if this tab sent that group to sign in.
 */
export function readSignIn(search: string): { connected?: string; group?: string } {
  const query = new URLSearchParams(search);
  const tried = connecting.get();
  if (!tried) return {};
  return {
    ...(query.get('connected') === tried ? { connected: tried } : {}),
    ...(query.get('group') === tried ? { group: tried } : {})
  };
}

const WELCOME_ADDED = 'afterm.welcomeAdded';

type Added = { did: string; step: 'find' | 'add' };
const isAdded = (v: Partial<Added> | null): v is Added =>
  typeof v?.did === 'string' && (v.step === 'find' || v.step === 'add');

/** The groups connected or started from the welcome screen in this tab, and the step each was added in. */
export const welcomeAdded = {
  list(): Added[] {
    try {
      const v = JSON.parse(sessionStorage.getItem(WELCOME_ADDED) ?? '[]');
      return Array.isArray(v) ? v.filter(isAdded) : [];
    } catch {
      return [];
    }
  },
  add(did: string, step: Added['step']) {
    const added = welcomeAdded.list();
    if (added.some((a) => a.did === did)) return;
    try {
      sessionStorage.setItem(WELCOME_ADDED, JSON.stringify([...added, { did, step }]));
    } catch {
      // No storage: the group still shows among the person's groups.
    }
  },
  clear() {
    try {
      sessionStorage.removeItem(WELCOME_ADDED);
    } catch {
      // Nothing kept.
    }
  }
};

/** Runs `again` when the page is shown from the page cache (Back). It only sets state, so the first one stays. */
export function useShownAgain(again: () => void) {
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => {
      if (e.persisted) again();
    };
    window.addEventListener('pageshow', shown);
    return () => window.removeEventListener('pageshow', shown);
  }, []);
}

/**
 * Sends the browser to a group's host to sign in, and back after to where `from` says, or to the group's
 * page without it. `busy` is the
 * group on its way; it stays set once the browser is leaving, until the page is shown again from the
 * page cache (Back).
 */
export function useConnect(from?: From): {
  busy: string | null;
  error: unknown;
  /** `setup` is for a new group that exists on its host but isn't connected yet. */
  connect: (group: string, opts?: { setup?: true }) => void;
  clearError: () => void;
} {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  // Set on every mount, so it also holds when StrictMode runs the effect twice.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useShownAgain(() => setBusy(null));
  const connect = (group: string, opts: { setup?: true } = {}) => {
    setBusy(group);
    setError(null);
    connecting.set(group);
    api.connect(group, { from, ...opts }).then(
      (r) => go(r.url),
      (e) => {
        if (!mounted.current) return;
        setError(e);
        setBusy(null);
      }
    );
  };
  return { busy, error, connect, clearError: () => setError(null) };
}
