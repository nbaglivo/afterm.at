import { log } from '../telemetry/log.ts';

type Deps = { url: string; fetch: typeof fetch; now?: () => number };

const LIST_HOSTS = 'xrpc/dev.nbaglivo.directory.listHosts';
const PAGE_SIZE = 100;
const MAX_PAGES = 20;
const PAGE_TIMEOUT_MS = 10_000;
const KEEP_MS = 60 * 60_000;

function origin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

/** The group hosts gin lists, kept for an hour. */
export class HostDirectory {
  private readonly url: string;
  private readonly fetch: typeof fetch;
  private readonly now: () => number;
  private list: string[] | null = null;
  private fetchedAt = 0;
  private refresh: Promise<void> | null = null;

  constructor(deps: Deps) {
    this.url = deps.url.replace(/\/+$/, '');
    this.fetch = deps.fetch;
    this.now = deps.now ?? Date.now;
  }

  /** Host origins, or null when there has never been a list. Never rejects. */
  async hosts(): Promise<string[] | null> {
    if (this.list && this.now() - this.fetchedAt < KEEP_MS) return this.list;
    this.refresh ??= this.load().finally(() => {
      this.refresh = null;
    });
    await this.refresh;
    return this.list;
  }

  private async load(): Promise<void> {
    try {
      const found = new Set<string>();
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
        if (cursor) params.set('cursor', cursor);
        const res = await this.fetch(`${this.url}/${LIST_HOSTS}?${params}`, {
          signal: AbortSignal.timeout(PAGE_TIMEOUT_MS)
        });
        if (!res.ok) throw new Error(`gin answered ${res.status}`);
        const body = (await res.json()) as { hosts?: unknown; cursor?: unknown } | null;
        if (!body || !Array.isArray(body.hosts)) throw new Error('gin sent no host list');
        for (const item of body.hosts) {
          const host = origin(item && typeof item === 'object' ? (item as { host?: unknown }).host : null);
          if (host) found.add(host);
        }
        if (typeof body.cursor !== 'string' || !body.cursor) break;
        cursor = body.cursor;
      }
      this.list = [...found];
      this.fetchedAt = this.now();
    } catch (err) {
      log.warn('group-search.directory', { err });
    }
  }
}
