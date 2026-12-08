import { StorageError } from './errors.ts';
import type { Agent } from './types.ts';

type Xrpc = { params?: Record<string, string | undefined>; body?: unknown; proxy?: string };

/** One XRPC call through a session: a GET without a body, a POST with one. Refusals become StorageErrors. */
export async function xrpc<T = any>(agent: Agent, nsid: string, { params, body, proxy }: Xrpc = {}): Promise<T> {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined) query.set(k, v);
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (proxy) headers['atproto-proxy'] = proxy;
  const res = await agent.fetchHandler(`/xrpc/${nsid}${query.size ? `?${query}` : ''}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new StorageError(res.status, json.error ?? 'UpstreamFailure', json.message);
  return json as T;
}
