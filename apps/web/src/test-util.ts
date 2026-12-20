import { vi } from 'vitest';

/** An in-memory localStorage (or sessionStorage): Node's own global hides jsdom's. */
export function memoryStorage(name: 'localStorage' | 'sessionStorage' = 'localStorage') {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear()
  };
  vi.stubGlobal(name, storage);
  return storage;
}

type Route = { status?: number; json: unknown } | ((init: RequestInit | undefined) => { status?: number; json: unknown });

/** Answers fetch by "METHOD /path" and records each request. */
export function mockApi(routes: Record<string, Route>) {
  const calls: { key: string; body: any }[] = [];
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${input}`;
    calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const route = routes[key];
    if (!route) return new Response(JSON.stringify({ error: 'NotMocked', message: key }), { status: 500 });
    const r = typeof route === 'function' ? route(init) : route;
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
  });
  vi.stubGlobal('fetch', fetch);
  return calls;
}

type Tab = { opener: unknown; closed: boolean; close: () => void; location: { replace: (url: string) => void } };

/**
 * The browser around the app: `window.open`, which a test can make return nothing as a blocker does, and
 * the channel the new tab tells the other tabs on. `opened` and `sent` are what the tabs were asked.
 */
export function fakeTabs() {
  const tabs = { blocked: false, opened: [] as string[], sent: [] as string[] };
  vi.stubGlobal(
    'open',
    vi.fn((url: string) => {
      tabs.opened.push(url);
      if (tabs.blocked) return null;
      const tab: Tab = {
        opener: window,
        closed: false,
        close: () => void (tab.closed = true),
        location: { replace: (to) => void tabs.sent.push(to) }
      };
      return tab;
    })
  );
  const channels = new Set<{ name: string; onmessage: ((e: { data: unknown }) => void) | null }>();
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      readonly name: string;
      constructor(name: string) {
        this.name = name;
        channels.add(this);
      }
      postMessage() {}
      close() {
        channels.delete(this);
      }
    }
  );
  /** What the new tab tells, as `/connected` does. */
  const tell = (outcome: { group: string; problem?: string }) => {
    for (const c of channels) if (c.name === 'afterm.groups') c.onmessage?.({ data: outcome });
  };
  return { tabs, tell };
}
