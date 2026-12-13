import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExpenseDraft } from '@aftermath/shared';
import { HistoryService } from '../history/service.ts';
import { FakeAuth, MemoryHistory, MemoryStorage } from '../routes/fakes.test-util.ts';
import { SqliteConfirmations } from '../storage/confirmations.ts';
import { MigratingLedger } from '../storage/ledger.ts';
import { openDatabase, SqliteLedger } from '../storage/ledger-db.ts';
import type { GroupSession } from '../storage/types.ts';
import { type ExpenseDeps, createExpenses } from './service.ts';
import { captureLogs } from '../telemetry/testing.test-util.ts';

const group = 'did:plc:group0000000000000000000';
const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const carol = 'did:plc:cccccccccccccccccccccccc';
const mallory = 'did:plc:mmmmmmmmmmmmmmmmmmmmmmmm';

let auth: FakeAuth;
let storage: MemoryStorage;
let entries: MemoryHistory;
let deps: ExpenseDeps;
let expenses: ReturnType<typeof createExpenses>;

const build = (history: MemoryHistory, historyTimeoutMs = 3000) => {
  const db = openDatabase(':memory:');
  deps = {
    auth,
    storage,
    ledger: new MigratingLedger(new SqliteLedger(db), storage),
    history: new HistoryService(new SqliteConfirmations(db), history),
    historyTimeoutMs
  };
  return createExpenses(deps);
};

beforeEach(() => {
  auth = new FakeAuth();
  storage = new MemoryStorage();
  entries = new MemoryHistory();
  storage.addMember(group, alice, ['admin', 'member']);
  storage.addMember(group, bob, ['member']);
  storage.addMember(group, carol, ['member']);
  for (const u of [alice, bob, carol, mallory]) auth.connect(u, group);
  expenses = build(entries);
});

const sessionOf = async (user: string): Promise<GroupSession> => {
  const opened = await expenses.open(user, group);
  if (!opened.ok) throw new Error(opened.error);
  return opened.session;
};

const taxi = (paidBy = alice, participants = [alice, bob, carol]): ExpenseDraft => ({
  title: 'Taxi',
  amount: 3000,
  currency: 'EUR',
  paidBy,
  split: { $type: 'at.afterm.expense#equal', participants: participants as never }
});

describe('open', () => {
  it('opens a member with their group session and roles', async () => {
    const opened = await expenses.open(alice, group);
    expect(opened.ok && opened.session.group).toBe(group);
    expect(opened.ok && opened.session.user).toBe(alice);
    expect(opened.ok && opened.member).toEqual({ did: alice, roles: ['admin', 'member'] });
  });

  it('is NotConnected without a group session', async () => {
    expect(await expenses.open(alice, 'did:plc:other000000000000000000')).toEqual({ ok: false, error: 'NotConnected' });
  });

  it('is NotAMember for someone connected but not in the group', async () => {
    expect(await expenses.open(mallory, group)).toEqual({ ok: false, error: 'NotAMember' });
  });
});

describe('addExpense', () => {
  it('writes one entry for an equal split and returns its item', async () => {
    const s = await sessionOf(alice);
    const added = await expenses.addExpense(s, taxi());
    if (!added.ok) throw new Error('not added');
    const { items } = await expenses.view(s);
    expect(items).toHaveLength(1);
    expect(items[0]!.uri).toBe(added.uri);
    expect(added.cid).toBe(items[0]!.cid);
    expect(added.item.uri).toBe(added.uri);
    expect(added.item.current).toMatchObject({ title: 'Taxi', amount: 3000, paidBy: alice, createdBy: alice });
  });

  it('returns the field errors and writes nothing for an invalid draft', async () => {
    const s = await sessionOf(alice);
    const added = await expenses.addExpense(s, { ...taxi(), amount: -5 });
    expect(added.ok).toBe(false);
    expect(!added.ok && added.errors.map((e) => e.field)).toContain('amount');
    expect((await expenses.view(s)).items).toHaveLength(0);
  });

  it("is 'written' when the adder's history entry is written", async () => {
    const added = await expenses.addExpense(await sessionOf(alice), taxi());
    expect(added.ok && added.history).toBe('written');
    expect(entries.entries.get(alice)?.size).toBe(1);
  });

  it("is 'pending' when the adder has no personal session", async () => {
    auth.noPersonal.add(alice);
    const added = await expenses.addExpense(await sessionOf(alice), taxi());
    expect(added.ok && added.history).toBe('pending');
    expect(entries.puts).toBe(0);
  });

  it("is 'pending' when the history write fails", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    entries.refuse = 'consent';
    const added = await expenses.addExpense(await sessionOf(alice), taxi());
    expect(added.ok && added.history).toBe('pending');
    warn.mockRestore();
  });

  it("is 'pending' when the history write runs past the timeout", async () => {
    const logs = captureLogs();
    const stuck = new MemoryHistory();
    stuck.put = () => new Promise(() => {});
    expenses = build(stuck, 20);
    const added = await expenses.addExpense(await sessionOf(alice), taxi());
    expect(added.ok && added.history).toBe('pending');
    expect(logs.entries()).toContainEqual(expect.objectContaining({ event: 'history.timeout', user: alice, timeoutMs: 20 }));
    logs.restore();
  });

  it('returns InvalidSplit and writes nothing for a malformed split', async () => {
    const s = await sessionOf(alice);
    for (const split of [undefined, { $type: 'at.afterm.expense#equal' }, { $type: 'at.afterm.expense#percent', shares: [1] }]) {
      const added = await expenses.addExpense(s, { ...taxi(), split: split as never });
      expect(added).toEqual({ ok: false, errors: [{ field: 'split', code: 'InvalidSplit', message: 'Invalid split' }] });
    }
    expect((await expenses.view(s)).items).toHaveLength(0);
  });

  it("never fails once written: a failed read-back is 'pending' with the written item", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = await sessionOf(alice);
    vi.spyOn(deps.ledger, 'list').mockRejectedValueOnce(new Error('read failed'));
    const added = await expenses.addExpense(s, taxi());
    if (!added.ok) throw new Error('not added');
    expect(added.history).toBe('pending');
    expect(added.item).toMatchObject({ kind: 'expense', uri: added.uri, cid: added.cid, deleted: false, createdBy: alice });
    expect(added.item.current).toMatchObject({ title: 'Taxi', amount: 3000, paidBy: alice });
    expect((await expenses.view(s)).items).toHaveLength(1);
    warn.mockRestore();
  });

  it("is 'notInvolved' when the adder neither paid nor is in the split", async () => {
    const added = await expenses.addExpense(await sessionOf(alice), taxi(bob, [bob, carol]));
    expect(added.ok && added.history).toBe('notInvolved');
    expect(entries.puts).toBe(0);
  });
});

describe('memberDids', () => {
  it("lists the group's members", async () => {
    expect(await expenses.memberDids(await sessionOf(bob))).toEqual([alice, bob, carol]);
  });
});

describe('balanceOf', () => {
  it("gives each person's net and the transfers they are in", async () => {
    const s = await sessionOf(alice);
    await expenses.addExpense(s, taxi());
    const view = await expenses.view(s);
    const mine = expenses.balanceOf(view, alice);
    expect(mine.balance).toEqual({ EUR: 2000 });
    expect(mine.transfers).toHaveLength(2);
    expect(mine.transfers).toEqual(
      expect.arrayContaining([
        { currency: 'EUR', from: bob, to: alice, amount: 1000 },
        { currency: 'EUR', from: carol, to: alice, amount: 1000 }
      ])
    );
    expect(expenses.balanceOf(view, bob)).toEqual({
      balance: { EUR: -1000 },
      transfers: [{ currency: 'EUR', from: bob, to: alice, amount: 1000 }]
    });
  });

  it('leaves out currencies where the person is even', async () => {
    const s = await sessionOf(alice);
    await expenses.addExpense(s, taxi(bob, [bob, carol]));
    expect(expenses.balanceOf(await expenses.view(s), alice)).toEqual({ balance: {}, transfers: [] });
  });
});
