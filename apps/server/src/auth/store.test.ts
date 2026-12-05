import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileStore, MemoryStore, prefixed } from './store.ts';

describe('stores', () => {
  it('memory store gets, sets, deletes and lists keys', async () => {
    const s = new MemoryStore<number>();
    await s.set('a', 1);
    await s.set('b', 2);
    await s.del('a');
    expect(await s.get('a')).toBeUndefined();
    expect(await s.keys()).toEqual(['b']);
  });

  it('file store survives a reload', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'afterm-')), 'sessions.json');
    const s = new FileStore<{ x: number }>(file);
    await s.set('k', { x: 1 });
    expect(await new FileStore<{ x: number }>(file).get('k')).toEqual({ x: 1 });
  });

  it('prefixed views keep users apart', async () => {
    const s = new MemoryStore<string>();
    const alice = prefixed(s, 'group:alice:');
    const bob = prefixed(s, 'group:bob:');
    await alice.set('did:plc:g', 'alice-session');
    await bob.set('did:plc:g', 'bob-session');
    expect(await alice.get('did:plc:g')).toBe('alice-session');
    expect(await bob.keys()).toEqual(['did:plc:g']);
  });
});
