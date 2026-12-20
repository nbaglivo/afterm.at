import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { readLimited } from './read-limited.ts';

setFlagsFromString('--expose-gc');
const collectGarbage = runInNewContext('gc') as () => void;

/** An answer in the given pieces; `cancel` is told when the rest is refused. */
const answer = (pieces: Iterable<Uint8Array>, cancel?: () => void) => {
  const left = pieces[Symbol.iterator]();
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        const next = left.next();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      },
      cancel
    })
  );
};

describe('readLimited', () => {
  it('reads an answer up to the limit, whatever the size of its pieces', async () => {
    const text = 'añ🙂'.repeat(500);
    const bytes = new TextEncoder().encode(text);
    const single = Array.from(bytes, (b) => Uint8Array.of(b));
    expect(await readLimited(answer(single), bytes.length)).toBe(text);
    expect(await readLimited(answer([bytes.subarray(0, 7), bytes.subarray(7)]), bytes.length)).toBe(text);
  });

  it('refuses an answer one byte over the limit and cancels the rest', async () => {
    const cancel = vi.fn();
    expect(await readLimited(answer([new Uint8Array(10), new Uint8Array(1), new Uint8Array(1)], cancel), 10)).toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('gives null without a body and an empty text for an empty one', async () => {
    expect(await readLimited(new Response(null), 10)).toBeNull();
    expect(await readLimited(answer([]), 10)).toBe('');
  });

  it('does not keep the pieces: each takes far more memory than its bytes', async () => {
    const pieces: WeakRef<Uint8Array>[] = [];
    let alive = Infinity;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (pieces.length < 2000) {
          const piece = Uint8Array.of(97);
          pieces.push(new WeakRef(piece));
          return controller.enqueue(piece);
        }
        // A WeakRef holds its target until the current task ends.
        await new Promise((r) => setImmediate(r));
        collectGarbage();
        alive = pieces.filter((ref) => ref.deref()).length;
        controller.close();
      }
    });
    expect(await readLimited(new Response(body), 4000)).toBe('a'.repeat(2000));
    expect(alive).toBeLessThan(200);
  });
});
