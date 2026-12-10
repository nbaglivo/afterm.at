import { describe, expect, it } from 'vitest';
import { CachedDirectory } from './cached.ts';
import type { GroupSession, Member } from './types.ts';

const s: GroupSession = { agent: null as any, group: 'did:plc:g', user: 'did:plc:u' };

function setup() {
  let clock = 0;
  const calls = { membership: 0, members: 0 };
  const state = { member: true, fail: false };
  const inner: any = {
    async membership(): Promise<Member | null> {
      calls.membership++;
      if (state.fail) throw new Error('host down');
      return state.member ? { did: s.user, roles: ['member'] } : null;
    },
    async members(): Promise<Member[]> {
      calls.members++;
      return state.member ? [{ did: s.user, roles: ['member'] }] : [];
    },
    async handleDomain() {
      return '.groups.test';
    }
  };
  const cache = new CachedDirectory(inner, 60_000, () => clock);
  return { cache, calls, state, tick: (ms: number) => (clock += ms) };
}

describe('CachedDirectory', () => {
  it('serves membership from the cache for 60 seconds', async () => {
    const { cache, calls, tick } = setup();
    await cache.membership(s);
    tick(60_000);
    await cache.membership(s);
    expect(calls.membership).toBe(1);
    tick(1);
    await cache.membership(s);
    expect(calls.membership).toBe(2);
  });

  it('sees a removed member once the entry expires', async () => {
    const { cache, state, tick } = setup();
    expect(await cache.membership(s)).not.toBeNull();
    state.member = false;
    tick(61_000);
    expect(await cache.membership(s)).toBeNull();
  });

  it('caches members per group', async () => {
    const { cache, calls } = setup();
    await cache.members(s);
    await cache.members({ ...s, user: 'did:plc:other' });
    expect(calls.members).toBe(1);
  });

  it('forgets a user and the group member list', async () => {
    const { cache, calls } = setup();
    await cache.membership(s);
    await cache.members(s);
    cache.forget(s.group, s.user);
    await cache.membership(s);
    await cache.members(s);
    expect(calls).toEqual({ membership: 2, members: 2 });
  });

  it('does not cache a rejection', async () => {
    const { cache, calls, state } = setup();
    state.fail = true;
    await expect(cache.membership(s)).rejects.toThrow('host down');
    state.fail = false;
    expect(await cache.membership(s)).not.toBeNull();
    expect(calls.membership).toBe(2);
  });

  it('passes other methods straight through', async () => {
    const { cache } = setup();
    expect(await cache.handleDomain()).toBe('.groups.test');
  });
});
