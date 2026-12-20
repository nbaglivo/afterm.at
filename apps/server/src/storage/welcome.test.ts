import { describe, expect, it } from 'vitest';
import { openDatabase } from './ledger-db.ts';
import { SqliteWelcome } from './welcome.ts';

const alice = 'did:plc:alice000000000000000';
const bob = 'did:plc:bob00000000000000000';

describe('SqliteWelcome', () => {
  it('is seen once marked, per person', () => {
    const w = new SqliteWelcome(openDatabase(':memory:'));
    expect(w.seen(alice)).toBe(false);
    w.markSeen(alice);
    w.markSeen(alice);
    expect(w.seen(alice)).toBe(true);
    expect(w.seen(bob)).toBe(false);
  });

  it('keeps the first date', () => {
    const db = openDatabase(':memory:');
    new SqliteWelcome(db, () => '2026-12-20T10:00:00.000Z').markSeen(alice);
    new SqliteWelcome(db, () => '2026-12-21T10:00:00.000Z').markSeen(alice);
    expect(db.prepare('SELECT seen_at FROM welcome_seen').all()).toEqual([{ seen_at: '2026-12-20T10:00:00.000Z' }]);
  });
});
