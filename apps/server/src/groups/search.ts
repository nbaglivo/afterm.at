import { context } from '@opentelemetry/api';
import { suppressTracing } from '@opentelemetry/core';
import { StorageError } from '../storage/errors.ts';
import type { GroupInfo, PersonalSession } from '../storage/types.ts';
import { groupSearchDuration, groupSearchRequests } from '../telemetry/metrics.ts';
import type { HostDirectory } from './directory.ts';
import type { Identity } from './finder.ts';

/** A group found on another host; `host` is the bare hostname. */
export type FoundGroup = { did: string; handle?: string; displayName?: string; host: string };
export type Found = { groups: FoundGroup[]; incomplete: boolean };

type ListOptions = { signal: AbortSignal; max: number; bytes: { page: number; total: number } };
type Deps = {
  directory: Pick<HostDirectory, 'hosts'>;
  list: (p: PersonalSession, hostDid: string, opts: ListOptions) => Promise<GroupInfo[]>;
  resolve: (did: string) => Promise<Identity>;
  /** The guarded outbound fetch, for describeServer. */
  fetch: typeof fetch;
  /** Skipped: /api/groups already asks it. */
  ownHost: string;
  random?: () => number;
};
type Outcome = 'ok' | 'unsupported' | 'timeout' | 'error';
type Entry = { found: Promise<Found>; forgotten: AbortController; expiry?: NodeJS.Timeout };

const TOTAL_MS = 15_000;
const HOST_MS = 5000;
const HOSTS_AT_ONCE = 6;
const MAX_HOSTS = 100;
/** Anyone can list a host, so only this many names become metric labels. */
const MAX_LABELS = 50;
const GROUPS_AT_ONCE = 6;
const MAX_GROUPS = 100;
/** Of a host's answers, unpacked: a small compressed answer can unpack to one that fills the memory. */
const MAX_BYTES = { page: 256 * 1024, total: 1024 * 1024 };
const MAX_NAME = 64;
/** One grapheme can hold any number of combining marks, so graphemes alone don't limit the size. */
const MAX_NAME_UNITS = 1000;
const KEEP_MS = 60 * 60_000;
const KEEP_INCOMPLETE_MS = 5 * 60_000;

/**
 * The groups a person is in on the hosts gin lists. Results are private: they
 * stay in memory and never reach logs, metrics or traces.
 */
export class GroupSearch {
  private readonly deps: Deps;
  private readonly ownOrigin: string;
  private readonly random: () => number;
  /** By origin, of the hosts in the list. */
  private readonly serviceDids = new Map<string, string>();
  /** Origins that used up their turn the last time, without those that left the list. */
  private readonly slow = new Set<string>();
  private readonly labels = new Set<string>();
  private readonly cache = new Map<string, Entry>();

  constructor(deps: Deps) {
    this.deps = deps;
    this.ownOrigin = new URL(deps.ownHost).origin;
    this.random = deps.random ?? Math.random;
  }

  /** Never rejects. Calls for the same person share one search and its result. */
  find(p: PersonalSession): Promise<Found> {
    const held = this.cache.get(p.user);
    if (held) return held.found;
    const forgotten = new AbortController();
    // Resolving a group puts its DID in the URL, and so in a span.
    const found = context.with(suppressTracing(context.active()), () => this.search(p, forgotten.signal));
    const entry: Entry = { found, forgotten };
    this.cache.set(p.user, entry);
    void found.then(({ incomplete }) => {
      // Forgotten while it ran, and perhaps replaced.
      if (this.cache.get(p.user) !== entry) return;
      entry.expiry = setTimeout(() => this.forget(p.user), incomplete ? KEEP_INCOMPLETE_MS : KEEP_MS);
      entry.expiry.unref();
    });
    return found;
  }

  /** Drops the result, and stops a search still running: it resolves at once, with no groups. */
  forget(user: string): void {
    const entry = this.cache.get(user);
    if (!entry) return;
    this.cache.delete(user);
    clearTimeout(entry.expiry);
    entry.forgotten.abort();
  }

  private async search(p: PersonalSession, forgotten: AbortSignal): Promise<Found> {
    const groups = new Map<string, FoundGroup>();
    let incomplete = false;
    const total = deadline(TOTAL_MS, forgotten);
    try {
      const hosts = await until(total.signal, this.deps.directory.hosts());
      if (!hosts) return { groups: [], incomplete: true };
      const others = [...new Set(hosts.map((host) => new URL(host).origin))].filter((origin) => origin !== this.ownOrigin);
      const asked = this.inOrder(others).slice(0, MAX_HOSTS);
      if (asked.length < others.length) incomplete = true;
      const finished = await pool(asked, HOSTS_AT_ONCE, total.signal, async (origin) => {
        if (!(await this.ask(p, origin, total.signal, forgotten, groups))) incomplete = true;
      });
      if (!finished) incomplete = true;
    } catch {
      incomplete = true;
    } finally {
      total.clear();
    }
    if (forgotten.aborted) return { groups: [], incomplete: true };
    return { groups: inTurns([...groups.values()]), incomplete };
  }

  /**
   * Random, so no host can count on being asked before the 15 s run out; hosts that were slow the
   * last time go after all the others, so they can't keep those from being asked.
   */
  private inOrder(origins: string[]): string[] {
    const listed = new Set(origins);
    for (const origin of this.slow) if (!listed.has(origin)) this.slow.delete(origin);
    for (const origin of this.serviceDids.keys()) if (!listed.has(origin)) this.serviceDids.delete(origin);
    const mixed = shuffled(origins, this.random);
    return [...mixed.filter((origin) => !this.slow.has(origin)), ...mixed.filter((origin) => this.slow.has(origin))];
  }

  private label(hostname: string): string {
    if (this.labels.size < MAX_LABELS) this.labels.add(hostname);
    return this.labels.has(hostname) ? hostname : 'other';
  }

  /** Adds the person's groups on one host to `groups`. False when some may be missing. */
  private async ask(
    p: PersonalSession,
    origin: string,
    total: AbortSignal,
    forgotten: AbortSignal,
    groups: Map<string, FoundGroup>
  ): Promise<boolean> {
    const { hostname } = new URL(origin);
    const started = performance.now();
    const turn = deadline(HOST_MS, total);
    let outcome: Outcome = 'ok';
    let unresolved = false;
    try {
      const hostDid = await this.serviceDid(origin, turn.signal);
      const listed = await until(turn.signal, this.deps.list(p, hostDid, { signal: turn.signal, max: MAX_GROUPS, bytes: MAX_BYTES }));
      const finished = await pool([...claims(listed)], GROUPS_AT_ONCE, turn.signal, async ([did, displayName]) => {
        try {
          const { handle, pds } = await until(turn.signal, this.deps.resolve(did));
          // A host can claim any group: only the group's own DID document says where it lives.
          if (new URL(pds).origin !== origin) return;
          groups.set(did, { did, ...(handle ? { handle } : {}), ...(displayName ? { displayName } : {}), host: hostname });
        } catch {
          unresolved = true;
        }
      });
      if (!finished) outcome = 'timeout';
    } catch (err) {
      outcome = turn.signal.aborted ? 'timeout' : isUnsupported(err) ? 'unsupported' : 'error';
    } finally {
      turn.clear();
    }
    // Cut off by forget, not by the host being slow.
    if (forgotten.aborted) return false;
    // Its service DID may have changed.
    if (outcome === 'error') this.serviceDids.delete(origin);
    if (outcome !== 'timeout') this.slow.delete(origin);
    // Cut off by the 15 s, it may not have had its whole turn: that says nothing about the host.
    else if (!total.aborted) this.slow.add(origin);
    groupSearchRequests.add(1, { host: this.label(hostname), outcome });
    groupSearchDuration.record(performance.now() - started, { outcome });
    return !unresolved && (outcome === 'ok' || outcome === 'unsupported');
  }

  private async serviceDid(origin: string, signal: AbortSignal): Promise<string> {
    const known = this.serviceDids.get(origin);
    if (known) return known;
    const url = new URL('/xrpc/com.atproto.server.describeServer', origin);
    const res = await until(signal, this.deps.fetch(url.href, { signal }));
    const body = (await until(signal, res.json().catch(() => null))) as { did?: unknown } | null;
    if (!res.ok) throw new StorageError(res.status, 'UpstreamFailure');
    if (typeof body?.did !== 'string' || !body.did.startsWith('did:')) throw new Error('The host has no service DID');
    this.serviceDids.set(origin, body.did);
    return body.did;
  }
}

const isUnsupported = (err: unknown) => err instanceof StorageError && (err.status === 404 || err.status === 501);

/** The groups a host says the person is in, as DID and name, without the junk. */
function claims(listed: unknown): Map<string, string> {
  if (!Array.isArray(listed)) throw new Error('The host sent no group list');
  const out = new Map<string, string>();
  for (const item of listed as ({ did?: unknown; displayName?: unknown } | null)[]) {
    if (typeof item?.did === 'string' && item.did.startsWith('did:')) out.set(item.did, shortName(item.displayName));
  }
  return out;
}

const segmenter = new Intl.Segmenter();

/** Control characters, and those that change the direction of the text around them. */
const UNWANTED = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
/** Anything that isn't blank: zero-width characters stay in a name, but don't make one. */
const VISIBLE = /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\u2800\uFFF9-\uFFFB]/u;

function shortName(name: unknown): string {
  if (typeof name !== 'string') return '';
  let text = name.replace(UNWANTED, '').trim();
  if (text.length > MAX_NAME_UNITS) text = text.slice(0, MAX_NAME_UNITS).replace(/[\uD800-\uDBFF]$/, '');
  let out = '';
  let length = 0;
  for (const { segment } of segmenter.segment(text)) {
    if (length++ === MAX_NAME) break;
    out += segment;
  }
  return VISIBLE.test(out) ? out : '';
}

const label = (g: FoundGroup) => g.displayName ?? g.handle ?? g.did;
const byName = (a: FoundGroup, b: FoundGroup) => label(a).localeCompare(label(b)) || (a.did < b.did ? -1 : 1);

function shuffled<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * The first group of each host by name, then the second of each, and so on, hosts sorted by their
 * first group: a host can claim any number of groups, and must not take all the first rows.
 */
export function inTurns(groups: FoundGroup[]): FoundGroup[] {
  const hosts = new Map<string, FoundGroup[]>();
  for (const g of [...groups].sort(byName)) {
    const own = hosts.get(g.host);
    if (own) own.push(g);
    else hosts.set(g.host, [g]);
  }
  // Hosts were added in the order of their first group.
  const lists = [...hosts.values()];
  const rounds = Math.max(0, ...lists.map((own) => own.length));
  return Array.from({ length: rounds }, (_, i) => lists.flatMap((own) => own[i] ?? [])).flat();
}

/** A signal that aborts after `ms`, or with its parent. */
function deadline(ms: number, parent?: AbortSignal): { signal: AbortSignal; clear(): void } {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, ms);
  parent?.addEventListener('abort', abort, { once: true });
  return {
    signal: controller.signal,
    clear() {
      clearTimeout(timer);
      parent?.removeEventListener('abort', abort);
    }
  };
}

/** `work`, or a rejection as soon as the signal aborts. A late answer or failure is ignored. */
function until<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

/** Runs `each` over the items, `size` at a time. False when the signal aborted before all were done. */
async function pool<T>(items: T[], size: number, signal: AbortSignal, each: (item: T) => Promise<void>): Promise<boolean> {
  const queue = items.values();
  const work = async () => {
    while (!signal.aborted) {
      const next = queue.next();
      if (next.done) return;
      await each(next.value);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, work));
  return !signal.aborted;
}
