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
