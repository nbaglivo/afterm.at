import { readLimited } from '../read-limited.ts';
import { StorageError } from './errors.ts';
import type { Agent } from './types.ts';

export type Xrpc = {
  params?: Record<string, string | undefined>;
  body?: unknown;
  proxy?: string;
  signal?: AbortSignal;
  /** Refuses an answer larger than this once unpacked, errors included, before parsing it. */
  maxBytes?: number;
  /** With `maxBytes`: told the size of the answer. */
  onBytes?: (size: number) => void;
};

/** One XRPC call through a session: a GET without a body, a POST with one. Refusals become StorageErrors. */
export async function xrpc<T = any>(agent: Agent, nsid: string, { params, body, proxy, signal, maxBytes, onBytes }: Xrpc = {}): Promise<T> {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined) query.set(k, v);
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (proxy) headers['atproto-proxy'] = proxy;
  const res = await agent.fetchHandler(`/xrpc/${nsid}${query.size ? `?${query}` : ''}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(signal ? { signal } : {})
  });
  const json = maxBytes === undefined ? await res.json().catch(() => ({})) : await limitedJson(res, maxBytes, onBytes);
  if (!res.ok) throw new StorageError(res.status, json.error ?? 'UpstreamFailure', json.message);
  return json as T;
}

/** A size limit only helps before parsing: JSON.parse blocks, and takes many times the size of its text. */
async function limitedJson(res: Response, maxBytes: number, onBytes?: (size: number) => void): Promise<any> {
  const text = res.body ? await readLimited(res, maxBytes) : '';
  if (text === null) throw new StorageError(502, 'ResponseTooLarge');
  onBytes?.(Buffer.byteLength(text));
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}
