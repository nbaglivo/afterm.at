import { createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'afterm_session';
export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;

const mac = (payload: string, secret: string) =>
  createHmac('sha256', secret).update(payload).digest('base64url');

/** `<did>.<expiresAt>.<hmac>`: names the signed-in person, nothing else. */
export function signSession(did: string, secret: string, now = Date.now()): string {
  const payload = `${did}.${now + SESSION_TTL_MS}`;
  return `${payload}.${mac(payload, secret)}`;
}

export function verifySession(value: string | undefined, secret: string, now = Date.now()): string | null {
  if (!value) return null;
  const cut = value.lastIndexOf('.');
  if (cut < 0) return null;
  const payload = value.slice(0, cut);
  const given = Buffer.from(value.slice(cut + 1));
  const expected = Buffer.from(mac(payload, secret));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const dot = payload.lastIndexOf('.');
  const did = payload.slice(0, dot);
  const expiresAt = Number(payload.slice(dot + 1));
  if (!did.startsWith('did:') || !(expiresAt > now)) return null;
  return did;
}
