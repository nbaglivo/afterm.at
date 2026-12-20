/** The decoded body as text, or null when it is missing or over `limit` bytes; then the rest is not read. */
export async function readLimited(res: Response, limit: number): Promise<string | null> {
  if (!res.body) return null;
  const reader = res.body.getReader();
  // One buffer, not a list of chunks: an answer in tiny chunks would take many times its size.
  let held = Buffer.alloc(0);
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const start = total;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    if (total > held.length) {
      const larger = Buffer.alloc(Math.min(limit, Math.max(total, held.length * 2, 4096)));
      held.copy(larger, 0, 0, start);
      held = larger;
    }
    held.set(value, start);
  }
  return held.toString('utf8', 0, total);
}
