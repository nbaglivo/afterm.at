import { StorageError } from '../storage/errors.ts';
import { spaceRef } from '../storage/names.ts';

export type Identity = { did: string; handle?: string; pds: string };

export type GroupLookup = {
  did: string;
  handle?: string;
  host: string;
  displayName?: string;
  avatar?: string;
  isGroup: boolean;
};

type Deps = { resolve: (id: string) => Promise<Identity>; fetch: typeof fetch };

const DID = /^did:[a-z]+:[a-zA-Z0-9._:%-]+$/;
const HANDLE = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

function candidate(text: string): string | null {
  const t = text.trim().replace(/^@/, '');
  if (DID.test(t)) return t;
  const lower = t.toLowerCase();
  // An IP address looks like a handle but is never one: a final all-digit label.
  if (/\.\d+$/.test(lower)) return null;
  return HANDLE.test(lower) ? lower : null;
}

/** What a person typed (a handle, a DID or a link) as the DIDs and handles to try, in order. */
export function parseGroupInput(q: string): string[] {
  const text = q.trim();
  if (!text) return [];
  const found: string[] = [];
  const add = (c: string | null) => {
    if (c && !found.includes(c)) found.push(c);
  };
  if (/^https?:\/\//i.test(text)) {
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      return [];
    }
    for (const segment of url.pathname.split('/')) {
      try {
        add(candidate(decodeURIComponent(segment)));
      } catch {
        // an undecodable segment is not a candidate
      }
    }
    add(candidate(url.hostname));
  } else {
    add(candidate(text));
  }
  return found;
}

const upstream = (message: string) => new StorageError(502, 'UpstreamFailure', message);

/** The most a whole lookup may take: it chains a resolution and up to two host fetches. */
const LOOKUP_DEADLINE_MS = 8000;

export class GroupFinder {
  private readonly deps: Deps;
  constructor(deps: Deps) {
    this.deps = deps;
  }

  async lookup(q: string): Promise<GroupLookup | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(upstream('The group lookup took too long')), LOOKUP_DEADLINE_MS);
    });
    try {
      return await Promise.race([this.find(q), deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async find(q: string): Promise<GroupLookup | null> {
    for (const id of parseGroupInput(q)) {
      let identity: Identity;
      try {
        identity = await this.deps.resolve(id);
      } catch {
        continue;
      }
      return this.describe(identity);
    }
    return null;
  }

  /** The service DID of the host a group lives on. */
  async hostServiceDid(group: string): Promise<string> {
    let pds: string;
    try {
      ({ pds } = await this.deps.resolve(group));
    } catch {
      throw upstream('The group could not be resolved');
    }
    const res = await this.get(new URL('/xrpc/com.atproto.server.describeServer', pds));
    const body = (await res.json().catch(() => null)) as { did?: unknown } | null;
    if (!res.ok || typeof body?.did !== 'string') throw upstream('The group host did not describe itself');
    return body.did;
  }

  private async describe({ did, handle, pds }: Identity): Promise<GroupLookup> {
    const host = new URL(pds).hostname;
    const declaration = await this.get(
      xrpc(pds, 'com.atproto.repo.getRecord', { repo: did, collection: 'org.atgrp.declaration', rkey: 'self' })
    );
    if (declaration.status >= 500) throw upstream('The group host failed');
    const isGroup = declaration.ok;
    const result: GroupLookup = { did, ...(handle ? { handle } : {}), host, isGroup };
    if (!isGroup) return result;

    const about = await this.get(
      xrpc(pds, 'com.atproto.space.getRecord', {
        space: spaceRef(did, 'org.atgrp.meta'),
        repo: did,
        collection: 'org.atgrp.about',
        rkey: 'self'
      })
    );
    if (!about.ok) return result;
    const value = ((await about.json().catch(() => null)) as { value?: any } | null)?.value;
    if (typeof value?.displayName === 'string') result.displayName = value.displayName;
    const cid = value?.avatar?.ref?.$link;
    if (typeof cid === 'string') result.avatar = xrpc(pds, 'com.atproto.sync.getBlob', { did, cid }).href;
    return result;
  }

  private async get(url: URL): Promise<Response> {
    try {
      return await this.deps.fetch(url.href);
    } catch {
      throw upstream('The group host did not answer');
    }
  }
}

function xrpc(pds: string, method: string, params: Record<string, string>): URL {
  const url = new URL(`/xrpc/${method}`, pds);
  url.search = new URLSearchParams(params).toString();
  return url;
}
