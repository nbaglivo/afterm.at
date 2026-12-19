import { type AddressInfo, createServer } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OAUTH_MAX_BYTES, oauthFetch } from './oauth-fetch.ts';

const METADATA = 'https://pds.test/.well-known/oauth-protected-resource';

function production(respond: () => Response) {
  const network = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respond());
  return { network, fetch: oauthFetch('https://app.test')! };
}

/** A body with no Content-Length, so only reading it shows its size. */
function streamed(bytes: number) {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(JSON.stringify('x'.repeat(bytes))));
      controller.close();
    }
  });
  return new Response(body, { headers: { 'content-type': 'application/json' } });
}

afterEach(() => vi.restoreAllMocks());

describe('oauthFetch', () => {
  it('reads an ordinary answer, also through a clone', async () => {
    const { fetch } = production(() => Response.json({ resource: 'https://pds.test' }));
    const res = await fetch(METADATA);
    expect(await res.clone().json()).toEqual({ resource: 'https://pds.test' });
    expect(await res.json()).toEqual({ resource: 'https://pds.test' });
  });

  it('stops reading an answer that is too large', async () => {
    const { fetch } = production(() => streamed(OAUTH_MAX_BYTES + 1));
    await expect(fetch(METADATA).then((res) => res.json())).rejects.toThrow();
  });

  it('refuses plain http without a request', async () => {
    const { fetch, network } = production(() => Response.json({}));
    await expect(fetch('http://pds.test/x')).rejects.toThrow();
    expect(network).not.toHaveBeenCalled();
  });

  // With the real fetch: the address is checked as the connection is made.
  it.each(['127.0.0.1', 'localhost'])('never connects to %s', async (host) => {
    let connections = 0;
    const server = createServer((socket) => {
      connections++;
      socket.destroy();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      await expect(globalThis.fetch(`https://${host}:${port}/x`)).rejects.toThrow();
      expect(connections).toBeGreaterThan(0);
      connections = 0;
      await expect(oauthFetch('https://app.test')!(`https://${host}:${port}/x`)).rejects.toThrow();
      expect(connections).toBe(0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('reaches a provider on its own port', async () => {
    const { fetch } = production(() => Response.json({ ok: true }));
    expect((await fetch('https://pds.test:8443/x')).ok).toBe(true);
  });

  it('leaves session requests, which carry a token, as they are', async () => {
    const { fetch } = production(() => streamed(OAUTH_MAX_BYTES + 1));
    const request = new Request('https://pds.test/xrpc/x', { headers: { authorization: 'DPoP token' } });
    expect(await (await fetch(request)).json()).toHaveLength(OAUTH_MAX_BYTES + 1);
    const init = { headers: { authorization: 'DPoP token' } };
    expect(await (await fetch('https://pds.test/xrpc/x', init)).json()).toHaveLength(OAUTH_MAX_BYTES + 1);
  });

  it('is left out in local development, where hosts are on this machine', () => {
    expect(oauthFetch('http://127.0.0.1:3000')).toBeUndefined();
  });
});
