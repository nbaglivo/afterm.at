import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { SqliteConfirmations } from './confirmations.ts';
import { openDatabase, SqliteLedger } from './ledger-db.ts';

const group = 'did:plc:group0000000000000000';
const alice = 'did:plc:alice000000000000000';
const bob = 'did:plc:bob00000000000000000';
const at = '2026-12-10T10:00:00.000Z';

const expense = {
  $type: 'at.afterm.expense',
  title: 'Taxi',
  amount: 1000,
  currency: 'EUR',
  paidBy: bob,
  split: { $type: 'at.afterm.expense#equal', participants: [alice, bob] }
} as any;
const payment = { $type: 'at.afterm.payment', amount: 500, currency: 'EUR', from: alice, to: bob } as any;

const row = (over: Partial<any> = {}) => ({
  group,
  uri: 'at://x/e/1',
  user: alice,
  cid: 'bafya',
  historyUri: null,
  confirmedAt: at,
  ...over
});

const entry = (n: number, record: any) => ({
  uri: `at://${group}/${record.$type}/${n}`,
  cid: `bafy${n}`,
  record: { ...record, createdBy: alice, createdAt: `2026-12-01T00:00:0${n}.000Z` }
});

describe('SqliteConfirmations', () => {
  it('upsert then get returns the row; a second upsert overwrites it', () => {
    const c = new SqliteConfirmations(openDatabase(':memory:'));
    c.upsert(row());
    expect(c.get('at://x/e/1', alice)).toEqual(row());
    c.upsert(row({ cid: 'bafyb', historyUri: 'at://h/1' }));
    expect(c.get('at://x/e/1', alice)).toEqual(row({ cid: 'bafyb', historyUri: 'at://h/1' }));
    c.remove('at://x/e/1', alice);
    expect(c.get('at://x/e/1', alice)).toBeUndefined();
  });

  it("forGroup returns only that group's rows", () => {
    const c = new SqliteConfirmations(openDatabase(':memory:'));
    c.upsert(row());
    c.upsert(row({ user: bob }));
    c.upsert(row({ group: 'did:plc:other', uri: 'at://y/e/2' }));
    const m = c.forGroup(group);
    expect([...m.keys()]).toEqual(['at://x/e/1']);
    expect([...m.get('at://x/e/1')!.keys()].sort()).toEqual([alice, bob].sort());
  });

  it('notInHistory returns only null-history rows of that user, limited, oldest first', () => {
    const c = new SqliteConfirmations(openDatabase(':memory:'));
    c.upsert(row({ uri: 'u3', confirmedAt: '2026-12-10T12:00:00.000Z' }));
    c.upsert(row({ uri: 'u1', confirmedAt: '2026-12-10T10:00:00.000Z' }));
    c.upsert(row({ uri: 'u2', confirmedAt: '2026-12-10T11:00:00.000Z' }));
    c.upsert(row({ uri: 'u4', historyUri: 'at://h/1' }));
    c.upsert(row({ uri: 'u5', user: bob }));
    expect(c.notInHistory(alice, 2).map((r) => r.uri)).toEqual(['u1', 'u2']);
    expect(c.countNotInHistory(alice)).toBe(3);
  });

  it('notInHistory leaves out the uris it is told to skip', () => {
    const c = new SqliteConfirmations(openDatabase(':memory:'));
    for (const uri of ['u1', 'u2', 'u3']) c.upsert(row({ uri }));
    expect(c.notInHistory(alice, 2, undefined, ['u1']).map((r) => r.uri)).toEqual(['u2', 'u3']);
    expect(c.notInHistory(alice, 10, [group], ['u1', 'u3']).map((r) => r.uri)).toEqual(['u2']);
  });
});

describe('seeding', () => {
  const seeded = (db: DatabaseSync) =>
    new SqliteConfirmations(db).forGroup(group);

  it('opening a v1 database adds the table and seeds rows for existing live expenses, none for deleted ones or payments', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'afterm-')), 'app.db');
    const v1 = new DatabaseSync(path);
    v1.exec(`
      CREATE TABLE ledger_entries (
        seq INTEGER PRIMARY KEY, group_did TEXT NOT NULL, uri TEXT NOT NULL UNIQUE, cid TEXT NOT NULL,
        collection TEXT NOT NULL, created_by TEXT, created_at TEXT, record TEXT NOT NULL
      );
      CREATE INDEX ledger_entries_group ON ledger_entries (group_did);
      CREATE TABLE migrated_groups (group_did TEXT PRIMARY KEY, migrated_at TEXT NOT NULL);
      PRAGMA user_version = 1;
    `);
    const live = entry(1, expense);
    const gone = entry(2, expense);
    const del = {
      uri: `at://${group}/at.afterm.revision/3`,
      cid: 'bafydel',
      record: {
        $type: 'at.afterm.revision',
        subject: { uri: gone.uri, cid: gone.cid },
        action: 'delete',
        createdBy: alice,
        createdAt: '2026-12-02T00:00:00.000Z'
      }
    };
    const pay = entry(4, payment);
    const ins = v1.prepare(
      'INSERT INTO ledger_entries (group_did, uri, cid, collection, record) VALUES (?, ?, ?, ?, ?)'
    );
    for (const e of [live, gone, del, pay]) ins.run(group, e.uri, e.cid, (e.record as any).$type, JSON.stringify(e.record));
    v1.close();

    const db = openDatabase(path);
    expect((db.prepare('PRAGMA user_version').get() as any).user_version).toBe(4);
    const m = seeded(db);
    expect([...m.keys()]).toEqual([live.uri]);
    expect([...m.get(live.uri)!.keys()].sort()).toEqual([alice, bob].sort());
    expect(m.get(live.uri)!.get(alice)).toMatchObject({ cid: live.cid, historyUri: null, group });
    db.close();
    const again = openDatabase(path);
    expect(seeded(again).size).toBe(1);
  });

  it('importEntries seeds rows for the imported group in the same transaction', () => {
    const db = openDatabase(':memory:');
    const l = new SqliteLedger(db, () => at);
    const e = entry(1, expense);
    l.importEntries(group, [e, entry(2, payment)]);
    const m = seeded(db);
    expect([...m.keys()]).toEqual([e.uri]);
    expect(m.get(e.uri)!.get(bob)).toEqual({ group, uri: e.uri, user: bob, cid: e.cid, historyUri: null, confirmedAt: at });
  });

  it('a failed import seeds nothing', () => {
    const db = openDatabase(':memory:');
    const l = new SqliteLedger(db, () => at);
    const bad = { uri: 'at:x/2', cid: 'c', record: { toJSON: () => { throw new Error('boom'); } } } as any;
    expect(() => l.importEntries(group, [entry(1, expense), bad])).toThrow('boom');
    expect(seeded(db).size).toBe(0);
  });

  it('notInHistory can be limited to some groups', () => {
    const c = new SqliteConfirmations(openDatabase(':memory:'));
    c.upsert(row());
    c.upsert(row({ group: 'did:plc:other', uri: 'at://y/e/2' }));
    expect(c.notInHistory(alice, 10, [group]).map((r) => r.uri)).toEqual(['at://x/e/1']);
    expect(c.notInHistory(alice, 10, [])).toEqual([]);
    expect(c.notInHistory(alice, 10)).toHaveLength(2);
  });
});
