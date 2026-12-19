import { describe, expect, it } from 'vitest';
import { SqliteGroupSearch } from './group-search.ts';
import { openDatabase } from './ledger-db.ts';

const alice = 'did:plc:alice000000000000000';
const bob = 'did:plc:bob00000000000000000';

describe('SqliteGroupSearch', () => {
  it('is ask until the person answers', () => {
    expect(new SqliteGroupSearch(openDatabase(':memory:')).get(alice)).toBe('ask');
  });

  it('keeps the last answer, per person', () => {
    const s = new SqliteGroupSearch(openDatabase(':memory:'));
    s.set(alice, true);
    expect(s.get(alice)).toBe('on');
    s.set(alice, false);
    expect(s.get(alice)).toBe('off');
    expect(s.get(bob)).toBe('ask');
  });

  it('records when the answer was given', () => {
    const db = openDatabase(':memory:');
    new SqliteGroupSearch(db, () => '2026-12-19T10:00:00.000Z').set(alice, true);
    expect(db.prepare('SELECT updated_at FROM group_search').get()).toEqual({ updated_at: '2026-12-19T10:00:00.000Z' });
  });
});
