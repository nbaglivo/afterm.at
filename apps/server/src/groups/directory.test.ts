import { afterEach, describe, expect, it, vi } from 'vitest';
import { HostDirectory } from './directory.ts';
import { captureLogs } from '../telemetry/testing.test-util.ts';

const base = 'https://gin.test/xrpc/dev.nbaglivo.directory.listHosts?limit=100';
const page = (hosts: unknown[], cursor?: string) => Response.json({ hosts, ...(cursor ? { cursor } : {}) });
const entry = (host: unknown) => ({ host, groups: 1 });
const minutes = (n: number) => n * 60_000;

function setup(respond: (url: string, call: number) => Response | Promise<Response>) {
  const urls: string[] = [];
  const fetch = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return respond(String(input), urls.length);
  }) as typeof globalThis.fetch;
  let time = 0;
  const directory = new HostDirectory({ url: 'https://gin.test', fetch, now: () => time });
  return { directory, urls, setNow: (t: number) => (time = t) };
}

afterEach(() => vi.restoreAllMocks());

describe('HostDirectory', () => {
  it('follows the cursor', async () => {
    const s = setup((_, n) => (n === 1 ? page([entry('https://a.test')], 'next') : page([entry('https://b.test')])));
    expect(await s.directory.hosts()).toEqual(['https://a.test', 'https://b.test']);
    expect(s.urls).toEqual([base, `${base}&cursor=next`]);
  });

  it('keeps the list for an hour', async () => {
    const s = setup(() => page([entry('https://a.test')]));
    await s.directory.hosts();
    s.setNow(minutes(59));
    await s.directory.hosts();
    expect(s.urls).toHaveLength(1);
    s.setNow(minutes(61));
    await s.directory.hosts();
    expect(s.urls).toHaveLength(2);
  });

  it('shares one fetch between calls at the same time', async () => {
    const s = setup(() => page([entry('https://a.test')]));
    const [x, y] = await Promise.all([s.directory.hosts(), s.directory.hosts()]);
    expect(x).toEqual(['https://a.test']);
    expect(y).toEqual(x);
    expect(s.urls).toHaveLength(1);
  });

  it('uses the last list when gin fails', async () => {
    const logs = captureLogs();
    const s = setup((_, n) => (n === 1 ? page([entry('https://a.test')]) : new Response('no', { status: 500 })));
    await s.directory.hosts();
    s.setNow(minutes(61));
    expect(await s.directory.hosts()).toEqual(['https://a.test']);
    expect(logs.entries().filter((e) => e.event === 'group-search.directory')).toHaveLength(1);
    s.setNow(minutes(62));
    await s.directory.hosts();
    expect(s.urls).toHaveLength(3);
    logs.restore();
  });

  it('answers null when there has never been a list', async () => {
    const logs = captureLogs();
    const s = setup((_, n) => (n === 1 ? Promise.reject(new Error('down')) : page([entry('https://a.test')])));
    expect(await s.directory.hosts()).toBeNull();
    expect(await s.directory.hosts()).toEqual(['https://a.test']);
    logs.restore();
  });

  it('treats a response that is not json or has no host list as a failed page', async () => {
    const logs = captureLogs();
    const bad = [new Response('<html>', { status: 200 }), Response.json({ hosts: 'x' })];
    const s = setup(() => bad.shift()!);
    expect(await s.directory.hosts()).toBeNull();
    expect(await s.directory.hosts()).toBeNull();
    logs.restore();
  });

  it('does not replace a full list with a partial one when a later page fails', async () => {
    const logs = captureLogs();
    const s = setup((_, n) => (n === 1 ? page([entry('https://a.test')]) : n === 2 ? page([entry('https://b.test')], 'c') : new Response('no', { status: 500 })));
    await s.directory.hosts();
    s.setNow(minutes(61));
    expect(await s.directory.hosts()).toEqual(['https://a.test']);
    logs.restore();
  });

  it('drops entries that are not https origins, and repeats', async () => {
    const s = setup(() =>
      page([entry('http://a.test'), entry('nonsense'), 42, null, entry(42), entry('https://A.test/path'), entry('https://a.test')])
    );
    expect(await s.directory.hosts()).toEqual(['https://a.test']);
  });

  it('stops after 20 pages and keeps what it has', async () => {
    const s = setup((_, n) => page([entry(`https://h${n}.test`)], 'more'));
    const hosts = await s.directory.hosts();
    expect(s.urls).toHaveLength(20);
    expect(hosts).toHaveLength(20);
    await s.directory.hosts();
    expect(s.urls).toHaveLength(20);
  });
});
