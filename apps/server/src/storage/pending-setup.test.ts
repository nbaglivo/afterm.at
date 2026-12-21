import { describe, expect, it } from 'vitest';
import { openDatabase } from './ledger-db.ts';
import { SqlitePendingSetup } from './pending-setup.ts';

const group = 'did:plc:group0000000000000000';
const other = 'did:plc:other0000000000000000';

describe('SqlitePendingSetup', () => {
  it('remembers a group until its setup is done, per group', () => {
    const p = new SqlitePendingSetup(openDatabase(':memory:'));
    expect(p.has(group)).toBe(false);
    p.mark(group);
    p.mark(group);
    expect(p.has(group)).toBe(true);
    expect(p.has(other)).toBe(false);
    p.done(group);
    expect(p.has(group)).toBe(false);
    p.done(group);
  });

  it('keeps the first date', () => {
    const db = openDatabase(':memory:');
    new SqlitePendingSetup(db, () => '2026-12-20T10:00:00.000Z').mark(group);
    new SqlitePendingSetup(db, () => '2026-12-21T10:00:00.000Z').mark(group);
    expect(db.prepare('SELECT created_at FROM groups_to_set_up').all()).toEqual([{ created_at: '2026-12-20T10:00:00.000Z' }]);
  });
});
