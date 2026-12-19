import { afterEach, describe, expect, it, vi } from 'vitest';

const guarded = vi.fn();
vi.mock('@atproto-labs/fetch-node', () => ({ safeFetchWrap: vi.fn(() => guarded) }));

const { outboundFetch } = await import('./outbound-fetch.ts');
const { safeFetchWrap } = await import('@atproto-labs/fetch-node');

afterEach(() => vi.restoreAllMocks());

describe('outboundFetch', () => {
  it('guards every request in production', () => {
    expect(outboundFetch('https://api.example.com')).toEqual({ fetch: guarded, guarded: true });
    expect(safeFetchWrap).toHaveBeenCalledWith({
      fetch: globalThis.fetch,
      responseMaxSize: 65536,
      timeout: 5000,
      allowImplicitRedirect: true
    });
  });

  it('is plain fetch with a timeout in local development', async () => {
    const plain = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok'));
    vi.mocked(safeFetchWrap).mockClear();
    const { fetch: fetcher, guarded: isGuarded } = outboundFetch('http://localhost:3000');
    expect(isGuarded).toBe(false);
    expect(safeFetchWrap).not.toHaveBeenCalled();
    await fetcher('http://localhost:9999/x');
    expect(plain).toHaveBeenCalledOnce();
    expect(plain.mock.calls[0]![1]!.signal).toBeInstanceOf(AbortSignal);
  });
});
