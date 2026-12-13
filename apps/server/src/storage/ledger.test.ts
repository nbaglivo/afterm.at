import { resolveLedger, type LedgerEntry } from '@aftermath/shared';
import { describe, expect, it } from 'vitest';
import { openDatabase, SqliteLedger } from './ledger-db.ts';
import { StorageError } from './errors.ts';
import { MigratingLedger, type LegacyLedgerReader } from './ledger.ts';
import type { GroupSession } from './types.ts';

const group = 'did:plc:group0000000000000000';
const alice = 'did:plc:alice000000000000000';
const bob = 'did:plc:bob00000000000000000';
const at = '2026-12-10T10:00:00.000Z';
const cid = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku';
const s: GroupSession = { agent: {} as any, group, user: alice };

const expenseRecord = {
  $type: 'at.afterm.expense',
  title: 'Taxi',
  amount: 1000,
  currency: 'EUR',
  paidBy: bob,
  split: { $type: 'at.afterm.expense#equal', participants: [alice, bob] },
  createdBy: bob,
  createdAt: at
} as any;

const legacyExpense: LedgerEntry = {
  uri: `at://did:plc:space/${group}/at.afterm.expense/aaa`,
  cid,
  record: expenseRecord
};
const legacyPayment: LedgerEntry = {
  uri: `at://did:plc:space/${group}/at.afterm.payment/bbb`,
  cid,
  record: {
    $type: 'at.afterm.payment',
    from: alice,
    to: bob,
    amount: 500,
    currency: 'EUR',
    createdBy: alice,
    createdAt: at
  } as any
};

function setup(entries: LedgerEntry[] = [legacyExpense, legacyPayment]) {
  const db = new SqliteLedger(openDatabase(':memory:'), () => at);
  const calls = { n: 0 };
  const legacy: LegacyLedgerReader = {
    listLedger: async () => {
      calls.n++;
      return entries;
    }
  };
  return { db, calls, legacy, ledger: new MigratingLedger(db, legacy) };
}

describe('MigratingLedger', () => {
  it('imports on the first list and not again', async () => {
    const { ledger, calls, db } = setup();
    expect(await ledger.list(s)).toEqual([legacyExpense, legacyPayment]);
    await ledger.list(s);
    expect(calls.n).toBe(1);
    expect(db.isMigrated(group)).toBe(true);
  });

  it('imports once for two lists started together', async () => {
    const db = new SqliteLedger(openDatabase(':memory:'), () => at);
    let calls = 0;
    let release!: (e: LedgerEntry[]) => void;
    const legacy: LegacyLedgerReader = {
      listLedger: () => {
        calls++;
        return new Promise((r) => (release = r));
      }
    };
    const ledger = new MigratingLedger(db, legacy);
    const a = ledger.list(s);
    const b = ledger.list(s);
    release([legacyExpense, legacyPayment]);
    expect((await Promise.all([a, b])).map((x) => x.length)).toEqual([2, 2]);
    expect(calls).toBe(1);
    expect(db.list(group)).toHaveLength(2);
  });

  it('treats a missing old space as an empty ledger and marks the group migrated', async () => {
    const db = new SqliteLedger(openDatabase(':memory:'), () => at);
    let calls = 0;
    const legacy: LegacyLedgerReader = {
      listLedger: async () => {
        calls++;
        throw new StorageError(404, 'SpaceNotFound', 'x');
      }
    };
    const ledger = new MigratingLedger(db, legacy);
    expect(await ledger.list(s)).toEqual([]);
    expect(db.isMigrated(group)).toBe(true);
    await ledger.list(s);
    expect(calls).toBe(1);
  });

  it('treats a missing old record as an empty ledger, whatever the status', async () => {
    const db = new SqliteLedger(openDatabase(':memory:'), () => at);
    const legacy: LegacyLedgerReader = {
      listLedger: async () => {
        throw new StorageError(400, 'RecordNotFound', 'x');
      }
    };
    expect(await new MigratingLedger(db, legacy).list(s)).toEqual([]);
    expect(db.isMigrated(group)).toBe(true);
  });

  it.each([
    ['a generic code', 'NotFound'],
    ['no code', '']
  ])('still fails on a bare 404 with %s', async (_, code) => {
    const db = new SqliteLedger(openDatabase(':memory:'), () => at);
    const legacy: LegacyLedgerReader = {
      listLedger: async () => {
        throw new StorageError(404, code, 'not found');
      }
    };
    await expect(new MigratingLedger(db, legacy).list(s)).rejects.toThrow('not found');
    expect(db.isMigrated(group)).toBe(false);
  });

  it('still fails and retries on other errors', async () => {
    const db = new SqliteLedger(openDatabase(':memory:'), () => at);
    const legacy: LegacyLedgerReader = {
      listLedger: async () => {
        throw new StorageError(502, 'UpstreamFailure', 'bad gateway');
      }
    };
    const ledger = new MigratingLedger(db, legacy);
    await expect(ledger.list(s)).rejects.toThrow('bad gateway');
    expect(db.isMigrated(group)).toBe(false);
  });

  it('retries after the legacy reader fails', async () => {
    const db = new SqliteLedger(openDatabase(':memory:'), () => at);
    let fail = true;
    const legacy: LegacyLedgerReader = {
      listLedger: async () => {
        if (fail) throw new Error('pds down');
        return [legacyExpense];
      }
    };
    const ledger = new MigratingLedger(db, legacy);
    await expect(ledger.list(s)).rejects.toThrow('pds down');
    expect(db.isMigrated(group)).toBe(false);
    fail = false;
    expect(await ledger.list(s)).toEqual([legacyExpense]);
    expect(db.isMigrated(group)).toBe(true);
  });

  it('carries a revision over so it still resolves', async () => {
    const revision: LedgerEntry = {
      uri: `at://did:plc:space/${group}/at.afterm.revision/ccc`,
      cid,
      record: {
        $type: 'at.afterm.revision',
        subject: { uri: legacyExpense.uri, cid: legacyExpense.cid },
        action: 'update',
        record: { ...expenseRecord, title: 'Cab' },
        createdBy: bob,
        createdAt: at
      } as any
    };
    const { ledger } = setup([legacyExpense, revision]);
    const items = resolveLedger(await ledger.list(s));
    expect(items).toHaveLength(1);
    expect((items[0]!.current as any).title).toBe('Cab');
  });

  it('imports before a write and lists the new entry last', async () => {
    const { ledger, calls } = setup();
    const { uri } = await ledger.write(s, {
      $type: 'at.afterm.payment',
      from: bob,
      to: alice,
      amount: 100,
      currency: 'EUR'
    } as any);
    expect(calls.n).toBe(1);
    const entries = await ledger.list(s);
    expect(entries.map((e) => e.uri)).toEqual([legacyExpense.uri, legacyPayment.uri, uri]);
  });

  it('skips the legacy reader for a group marked new', async () => {
    const { ledger, calls, db } = setup();
    ledger.markNew(group);
    expect(await ledger.list(s)).toEqual([]);
    expect(calls.n).toBe(0);
    expect(db.isMigrated(group)).toBe(true);
  });
});
