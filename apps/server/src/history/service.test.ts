import { type LedgerItem, historyKey } from '@aftermath/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryHistory } from '../routes/fakes.test-util.ts';
import { SqliteConfirmations } from '../storage/confirmations.ts';
import { openDatabase } from '../storage/ledger-db.ts';
import type { PersonalSession } from '../storage/types.ts';
import { HistoryService } from './service.ts';

const group = 'did:plc:group0000000000000000000';
const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const uri = `at://did:plc:space/${group}/at.afterm.expense/e1`;
const info = { did: group, handle: 'trip.groups.test', displayName: 'Trip' };
const session = (user: string) => ({ agent: {}, user }) as unknown as PersonalSession;

const expense = (over: object = {}) => ({
  $type: 'at.afterm.expense',
  title: 'Taxi',
  amount: 10000,
  currency: 'EUR',
  paidBy: alice,
  split: { $type: 'at.afterm.expense#equal', participants: [alice, bob] },
  createdBy: alice,
  createdAt: '2026-12-01T10:00:00.000Z',
  ...over
});
const item = (over: Partial<LedgerItem> = {}, current: object | null = expense()): LedgerItem =>
  ({
    kind: 'expense',
    uri,
    cid: 'cid1',
    versionCid: 'cid1',
    current,
    deleted: false,
    createdBy: alice,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    history: [],
    ...over
  }) as unknown as LedgerItem;

let confirmations: SqliteConfirmations;
let history: MemoryHistory;
let service: HistoryService;
let tick: number;

beforeEach(() => {
  confirmations = new SqliteConfirmations(openDatabase(':memory:'));
  history = new MemoryHistory();
  tick = 0;
  service = new HistoryService(confirmations, history, () => `2026-12-02T10:00:0${tick++}.000Z`);
});

const entry = (user: string) => history.entries.get(user)?.get(historyKey(uri));

describe('record', () => {
  it('writes active with myShare 50 for a 100 equal split, and a row with the version cid', async () => {
    await service.record(session(bob), info, item());
    expect(entry(bob)).toMatchObject({
      status: 'active',
      myShare: 5000,
      amount: 10000,
      addedBy: alice,
      expenseDate: '2026-12-01T10:00:00.000Z',
      group: { did: group, name: 'Trip' },
      expense: { uri, cid: 'cid1' }
    });
    expect(entry(bob)!.previous).toBeUndefined();
    expect(confirmations.get(uri, bob)).toMatchObject({ cid: 'cid1', historyUri: expect.stringContaining('historyEntry') });
  });

  it('names the group by its handle when it has no display name', async () => {
    await service.record(session(bob), { did: group, handle: 'trip.groups.test' }, item());
    expect(entry(bob)!.group).toEqual({ did: group, name: 'trip.groups.test' });
  });

  it('after an edit pushes the earlier version onto previous', async () => {
    await service.record(session(bob), info, item());
    await service.record(session(bob), info, item({ versionCid: 'cid2' }, expense({ amount: 20000, title: 'Taxi 2' })));
    const e = entry(bob)!;
    expect(e).toMatchObject({ amount: 20000, myShare: 10000, expense: { cid: 'cid2' } });
    expect(e.previous).toEqual([
      { title: 'Taxi', amount: 10000, currency: 'EUR', paidBy: alice, myShare: 5000, confirmedAt: '2026-12-02T10:00:00.000Z' }
    ]);
  });

  it('keeps at most 20 previous versions, newest first', async () => {
    for (let i = 0; i < 25; i++) {
      await service.record(session(bob), info, item({ versionCid: `c${i}` }, expense({ title: `T${i}` })));
    }
    const prev = entry(bob)!.previous!;
    expect(prev).toHaveLength(20);
    expect(prev[0]!.title).toBe('T23');
  });

  it('on a deleted item writes status deleted and keeps the fields', async () => {
    await service.record(session(bob), info, item());
    await service.record(session(bob), info, item({ versionCid: 'cid2', deleted: true }, null));
    expect(entry(bob)).toMatchObject({ status: 'deleted', title: 'Taxi', myShare: 5000, expense: { cid: 'cid1' } });
    expect(confirmations.get(uri, bob)!.cid).toBe('cid2');
  });

  it('for someone removed by an edit writes status removedMe', async () => {
    await service.record(session(bob), info, item());
    const edited = item({ versionCid: 'cid2' }, expense({ split: { $type: 'at.afterm.expense#equal', participants: [alice] } }));
    await service.record(session(bob), info, edited);
    expect(entry(bob)).toMatchObject({ status: 'removedMe', myShare: 5000 });
  });

  it('writes nothing for a deleted item with no entry, but still records the row without a uri', async () => {
    await service.record(session(bob), info, item({ versionCid: 'cid2', deleted: true }, null));
    expect(history.puts).toBe(0);
    expect(confirmations.get(uri, bob)).toMatchObject({ cid: 'cid2', historyUri: null });
  });

  it('leaves no row when the PDS write fails', async () => {
    history.refuse = 'down';
    await expect(service.record(session(bob), info, item())).rejects.toThrow();
    expect(confirmations.get(uri, bob)).toBeUndefined();
  });
});

describe('status', () => {
  it('the adder is null; the other participant is unconfirmed; waiting lists them', async () => {
    await service.record(session(alice), info, item());
    const s = service.status(group, [item()], alice);
    expect(s[uri]).toEqual({ mine: null, waiting: [bob] });
    expect(service.status(group, [item()], bob)[uri]).toEqual({ mine: 'unconfirmed', waiting: [bob] });
    expect(service.pendingCount(group, [item()], bob)).toBe(1);
    expect(service.pendingCount(group, [item()], alice)).toBe(0);
  });

  it('leaves payments out', () => {
    expect(service.status(group, [item({ kind: 'payment' } as never)], bob)).toEqual({});
  });
});
