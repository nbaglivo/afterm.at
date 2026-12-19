import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { constants, createGzip } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import type { Agent } from './types.ts';
import { xrpc } from './xrpc.ts';

let server: http.Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
});

/** A PDS on this machine, passing on what `answer` writes. */
async function pds(answer: http.RequestListener): Promise<Agent> {
  server = http.createServer(answer);
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { did: 'did:plc:me', fetchHandler: (path, init) => fetch(`http://127.0.0.1:${port}${path}`, init) };
}

describe('xrpc with maxBytes', () => {
  it.each([200, 501])('refuses an answer that unpacks past the limit, without reading it whole: %i', async (status) => {
    let closed!: () => void;
    const hungUp = new Promise<void>((resolve) => (closed = resolve));
    const agent = await pds((_, res) => {
      res.on('close', closed);
      res.writeHead(status, { 'content-type': 'application/json', 'content-encoding': 'gzip' });
      const gzip = createGzip();
      gzip.pipe(res);
      gzip.write(`{"groups":["${'a'.repeat(8 * 1024 * 1024)}`);
      // Never ended: waiting for the whole answer would take forever.
      gzip.flush(constants.Z_SYNC_FLUSH);
    });
    await expect(xrpc(agent, 'test.big', { maxBytes: 1024 })).rejects.toMatchObject({
      name: 'StorageError',
      status: 502,
      error: 'ResponseTooLarge'
    });
    await hungUp;
  });

  it('reads an answer up to the limit', async () => {
    const body = JSON.stringify({ name: 'Café' });
    const size = Buffer.byteLength(body);
    const agent = await pds((_, res) => res.end(body));
    expect(await xrpc(agent, 'test.small', { maxBytes: size })).toEqual({ name: 'Café' });
    await expect(xrpc(agent, 'test.small', { maxBytes: size - 1 })).rejects.toMatchObject({ error: 'ResponseTooLarge' });
  });

  it('keeps the refusal of a small error answer, with or without a body', async () => {
    const agent = await pds((req, res) => {
      res.statusCode = 501;
      res.end(req.url!.endsWith('empty') ? undefined : JSON.stringify({ error: 'MethodNotImplemented', message: 'no' }));
    });
    await expect(xrpc(agent, 'test.refused', { maxBytes: 1024 })).rejects.toMatchObject({
      status: 501,
      error: 'MethodNotImplemented',
      message: 'no'
    });
    await expect(xrpc(agent, 'test.empty', { maxBytes: 1024 })).rejects.toMatchObject({ status: 501, error: 'UpstreamFailure' });
  });

  it('fails when the answer breaks off', async () => {
    const agent = await pds((_, res) => {
      res.writeHead(200, { 'content-length': '100' });
      res.write('{"groups":', () => res.destroy());
    });
    await expect(xrpc(agent, 'test.broken', { maxBytes: 1024 })).rejects.toThrow();
  });
});
