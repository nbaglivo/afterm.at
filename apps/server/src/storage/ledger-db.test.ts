import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { StorageError } from './errors.ts';
import { nextTid, openDatabase, SqliteLedger } from './ledger-db.ts';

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

const ledger = () => new SqliteLedger(openDatabase(':memory:'), () => at);

describe('SqliteLedger', () => {
  it('stamps and lists an appended entry', () => {
    const l = ledger();
    const { uri, cid } = l.append(group, alice, { ...expense, createdBy: bob });
    expect(uri).toMatch(/^at:\/\/did:plc:group0+\/at\.afterm\.expense\/[a-z2-7]{13}$/);
    expect(cid).toMatch(/^bafkrei[a-z2-7]{52}$/);
    expect(l.list(group)).toEqual([{ uri, cid, record: { ...expense, createdBy: alice, createdAt: at } }]);
  });

  it('stamps the record nested in a revision', () => {
    const l = ledger();
    const first = l.append(group, alice, expense);
    l.append(group, bob, {
      $type: 'at.afterm.revision',
      subject: { uri: first.uri, cid: first.cid },
      action: 'update',
      record: expense
    } as any);
    const rev = l.list(group)[1]!.record as any;
    expect(rev).toMatchObject({ createdBy: bob, createdAt: at, record: { createdBy: bob, createdAt: at } });
  });

  it('refuses a record that fails its lexicon', () => {
    const { title: _, ...bad } = expense;
    try {
      ledger().append(group, alice, bad);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(StorageError);
      expect((e as StorageError).error).toBe('InvalidRecord');
    }
  });

  it('lists nothing for another group', () => {
    const l = ledger();
    l.append(group, alice, expense);
    expect(l.list('did:plc:other')).toEqual([]);
  });

  it('imports entries verbatim, once, and marks the group migrated', () => {
    const src = ledger();
    src.append(group, alice, expense);
    const entries = src.list(group).map((e) => ({ ...e, uri: `space/x/${e.uri}`, cid: 'bafyold' }));
    const l = ledger();
    expect(l.isMigrated(group)).toBe(false);
    l.importEntries(group, entries);
    l.importEntries(group, entries);
    expect(l.list(group)).toEqual(entries);
    expect(l.isMigrated(group)).toBe(true);
    expect(l.isMigrated('did:plc:other')).toBe(false);
  });

  it('stores nothing and rethrows the original error when an import fails', () => {
    const l = ledger();
    const good = { uri: 'at:space/x/1', cid: 'bafyold', record: expense };
    const bad = { uri: 'at:space/x/2', cid: 'bafyold', record: { toJSON: () => { throw new Error('boom'); } } } as any;
    expect(() => l.importEntries(group, [good, bad])).toThrow('boom');
    expect(l.list(group)).toEqual([]);
    expect(l.isMigrated(group)).toBe(false);
  });

  it('keeps the original error when sqlite already rolled back', () => {
    const l = ledger();
    const db = (l as any).db;
    const exec = db.exec.bind(db);
    db.exec = (sql: string) => {
      if (sql === 'ROLLBACK') {
        exec('ROLLBACK');
        throw new Error('no transaction is active');
      }
      return exec(sql);
    };
    const bad = { uri: 'at:space/x/2', cid: 'c', record: { toJSON: () => { throw new Error('boom'); } } } as any;
    expect(() => l.importEntries(group, [bad])).toThrow('boom');
  });

  it('marks a group migrated without entries', () => {
    const l = ledger();
    l.markMigrated(group);
    expect(l.isMigrated(group)).toBe(true);
  });

  it('keeps entries when the same file is reopened', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'ledger-')), 'app.db');
    const db = openDatabase(path);
    new SqliteLedger(db, () => at).append(group, alice, expense);
    db.close();
    const again = new SqliteLedger(openDatabase(path), () => at);
    expect(again.list(group)).toHaveLength(1);
  });

  it('adds the groups still to be set up to a version 4 database, keeping its data', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'ledger-')), 'app.db');
    const db = openDatabase(path);
    new SqliteLedger(db, () => at).append(group, alice, expense);
    db.prepare('INSERT INTO welcome_seen (user_did, seen_at) VALUES (?, ?)').run(alice, at);
    db.exec('DROP TABLE groups_to_set_up; PRAGMA user_version = 4');
    db.close();
    const old = new DatabaseSync(path);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: 4 });
    old.close();
    const again = openDatabase(path);
    expect(again.prepare('PRAGMA user_version').get()).toEqual({ user_version: 5 });
    expect(new SqliteLedger(again, () => at).list(group)).toHaveLength(1);
    expect(again.prepare('SELECT user_did FROM welcome_seen').all()).toEqual([{ user_did: alice }]);
    expect(again.prepare('SELECT group_did FROM groups_to_set_up').all()).toEqual([]);
  });

  it('creates the data directory on a fresh install', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'ledger-')), 'fresh', 'app.db');
    expect(() => openDatabase(path)).not.toThrow();
  });
});

describe('nextTid', () => {
  it('is 13 chars and strictly increasing', () => {
    let prev = '';
    for (let i = 0; i < 1000; i++) {
      const t = nextTid();
      expect(t).toHaveLength(13);
      expect(t > prev).toBe(true);
      prev = t;
    }
  });
});
