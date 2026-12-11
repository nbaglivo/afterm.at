import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatAmount } from '@aftermath/shared';
import { createExpenses } from '../expenses/service.ts';
import { HistoryService } from '../history/service.ts';
import { FakeAuth, MemoryHistory, MemoryStorage } from '../routes/fakes.test-util.ts';
import { SqliteConfirmations } from '../storage/confirmations.ts';
import { MigratingLedger } from '../storage/ledger.ts';
import { openDatabase, SqliteLedger } from '../storage/ledger-db.ts';
import type { GroupInfo, GroupSession, PersonalSession } from '../storage/types.ts';
import { type ToolDeps, addExpense, getBalance, listGroups } from './tools.ts';

const household = 'did:plc:household0000000000000000';
const home = 'did:plc:home000000000000000000000';
const office = 'did:plc:office00000000000000000000';
const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const carol = 'did:plc:cccccccccccccccccccccccc';
const WEB = 'https://afterm.test';

/** MemoryStorage with a name and handle per group. */
class NamedStorage extends MemoryStorage {
  infos = new Map<string, GroupInfo>();
  async groupInfo(s: GroupSession): Promise<GroupInfo> {
    return this.infos.get(s.group) ?? { did: s.group };
  }
  async myGroups(p: PersonalSession): Promise<GroupInfo[]> {
    return [...this.memberships].filter(([, m]) => m.has(p.user)).map(([did]) => ({ did, handle: this.infos.get(did)?.handle }));
  }
}

let auth: FakeAuth;
let storage: NamedStorage;
let clock: number;
let d: ToolDeps;

const named = (did: string, displayName: string, handle: string) => {
  storage.infos.set(did, { did, displayName, handle });
  for (const u of [alice, bob, carol]) storage.addMember(did, u, u === alice ? ['admin', 'member'] : ['member']);
};

beforeEach(async () => {
  auth = new FakeAuth();
  storage = new NamedStorage();
  clock = Date.parse('2026-12-11T10:00:00.000Z');
  named(household, 'Household', 'household.groups.test');
  for (const u of [alice, bob, carol]) auth.connect(u, household);
  auth.handles.set(alice, 'alice.test');
  auth.handles.set(bob, 'bob.test');
  const db = openDatabase(':memory:');
  const expenses = createExpenses({
    auth,
    storage,
    ledger: new MigratingLedger(new SqliteLedger(db, () => new Date(clock).toISOString()), storage),
    history: new HistoryService(new SqliteConfirmations(db), new MemoryHistory()),
    historyTimeoutMs: 3000
  });
  const names: Record<string, string> = { [alice]: 'Alice', [bob]: 'Bob' };
  d = {
    auth,
    storage,
    expenses,
    displayNames: async (dids) => Object.fromEntries(dids.filter((x) => names[x]).map((x) => [x, names[x]!])),
    webUrl: WEB,
    now: () => clock
  };
  // An earlier expense: bob paid 90 EUR for all three.
  const opened = await expenses.open(bob, household);
  if (!opened.ok) throw new Error(opened.error);
  await expenses.addExpense(opened.session, {
    title: 'Groceries',
    amount: 9000,
    currency: 'EUR',
    paidBy: bob,
    split: { $type: 'at.afterm.expense#equal', participants: [alice, bob, carol] as never }
  });
  clock += 3_600_000;
});

const beer = { group: 'household', title: 'Beer', amount: '10' };
const ledgerSize = async () => {
  const opened = await d.expenses.open(alice, household);
  if (!opened.ok) throw new Error(opened.error);
  return (await d.expenses.view(opened.session)).items.length;
};
const added = async (input: Parameters<typeof addExpense>[2]) => {
  const out = await addExpense(d, alice, input);
  if (!out.ok) throw new Error(`${out.code}: ${out.message}`);
  return out;
};

describe('addExpense', () => {
  it('adds with defaults', async () => {
    const out = await added(beer);
    expect(out.status).toBe('added');
    expect(out.group).toEqual({
      id: household,
      name: 'Household',
      handle: 'household.groups.test',
      connected: true,
      url: `${WEB}/groups/${encodeURIComponent(household)}`
    });
    expect(out.expense.title).toBe('Beer');
    expect(out.expense.amount).toEqual({ minor: 1000, currency: 'EUR', text: '10.00 EUR' });
    expect(out.expense.paidBy).toEqual({ did: alice, handle: 'alice.test', displayName: 'Alice' });
    expect(out.expense.participants.map((p) => p.did)).toEqual([alice, bob, carol]);
    expect(out.expense.participants[2]).toEqual({ did: carol });
    expect(out.balance).toHaveLength(1);
    const [eur] = out.balance;
    expect(eur!.currency).toBe('EUR');
    expect(eur!.text).toBe(formatAmount(eur!.minor, 'EUR'));
    expect(eur!.minor).toBeLessThan(-2300);
    expect(await ledgerSize()).toBe(2);
  });

  it('uses the currency asked for', async () => {
    const out = await added({ ...beer, currency: 'usd' });
    expect(out.expense.amount).toEqual({ minor: 1000, currency: 'USD', text: '10.00 USD' });
  });

  it('narrows participants and payer', async () => {
    const out = await added({ ...beer, participants: ['@bob.test', 'alice.test'], paidBy: 'BOB.TEST' });
    expect(out.expense.paidBy.did).toBe(bob);
    expect(out.expense.participants.map((p) => p.did)).toEqual([bob, alice]);
  });

  it('takes members by DID', async () => {
    const out = await added({ ...beer, participants: [carol], paidBy: carol });
    expect(out.expense.paidBy.did).toBe(carol);
    expect(out.expense.participants.map((p) => p.did)).toEqual([carol]);
  });

  it('UnknownMember lists members', async () => {
    const out = await addExpense(d, alice, { ...beer, participants: ['dave.test'] });
    expect(out).toMatchObject({ ok: false, code: 'UnknownMember' });
    expect(!out.ok && out.message).toContain('dave.test');
    expect(!out.ok && out.members).toEqual([
      { did: alice, handle: 'alice.test', displayName: 'Alice' },
      { did: bob, handle: 'bob.test', displayName: 'Bob' },
      { did: carol }
    ]);
    expect(await ledgerSize()).toBe(1);
  });

  it('UnknownMember for a payer who is not a member', async () => {
    expect(await addExpense(d, alice, { ...beer, paidBy: 'did:plc:dave' })).toMatchObject({ ok: false, code: 'UnknownMember' });
  });

  it('dedupes within 120 s', async () => {
    const first = await added(beer);
    clock += 60_000;
    const again = await added(beer);
    expect(again.status).toBe('duplicate');
    expect(again.expense.uri).toBe(first.expense.uri);
    expect(again.balance).toEqual(first.balance);
    expect(await ledgerSize()).toBe(2);
    const sameAgain = await added({ ...beer, title: ' beer ', amount: '10.00' });
    expect(sameAgain.status).toBe('duplicate');
  });

  it('adds once when two identical calls run together', async () => {
    const [a, b] = await Promise.all([addExpense(d, alice, beer), addExpense(d, alice, beer)]);
    expect([a, b].map((o) => (o.ok ? o.status : o.code))).toEqual(['added', 'duplicate']);
    expect(await ledgerSize()).toBe(2);
  });

  it('adds again after 120 s', async () => {
    await added(beer);
    clock += 121_000;
    expect((await added(beer)).status).toBe('added');
    expect(await ledgerSize()).toBe(3);
  });

  it('adds again with allowDuplicate', async () => {
    await added(beer);
    expect((await added({ ...beer, allowDuplicate: true })).status).toBe('added');
    expect(await ledgerSize()).toBe(3);
  });

  it('adds again with another participant set', async () => {
    await added(beer);
    expect((await added({ ...beer, participants: ['alice.test', 'bob.test'] })).status).toBe('added');
    expect(await ledgerSize()).toBe(3);
  });

  it('does not count a same expense added by someone else', async () => {
    await addExpense(d, bob, { ...beer, paidBy: 'alice.test' });
    expect((await added(beer)).status).toBe('added');
  });

  it('dedupe counts an expense added in the web app', async () => {
    const opened = await d.expenses.open(alice, household);
    if (!opened.ok) throw new Error(opened.error);
    const web = await d.expenses.addExpense(opened.session, {
      title: 'Beer',
      amount: 1000,
      currency: 'EUR',
      paidBy: alice,
      split: { $type: 'at.afterm.expense#equal', participants: [carol, bob, alice] as never }
    });
    clock += 30_000;
    const out = await added(beer);
    expect(out.status).toBe('duplicate');
    expect(out.expense.uri).toBe(web.ok && web.uri);
  });

  it('historyNote is present without a personal session', async () => {
    auth.noPersonal.add(alice);
    const out = await added(beer);
    expect(out.historyNote).toBe(
      'Your private history entry will be waiting for you to confirm next time you open Afterm.at.'
    );
  });

  it('historyNote is absent with a personal session', async () => {
    expect((await added(beer)).historyNote).toBeUndefined();
  });

  it('is Invalid with the field errors for an empty title', async () => {
    const out = await addExpense(d, alice, { ...beer, title: '  ' });
    expect(out).toMatchObject({ ok: false, code: 'Invalid' });
    expect(!out.ok && out.errors?.map((e) => e.field)).toContain('title');
  });
});

describe('amounts', () => {
  it.each([
    ['10', 1000],
    ['10.5', 1050],
    ['10,50', 1050]
  ])('accepts %s', async (amount, minor) => {
    expect((await added({ ...beer, amount })).expense.amount.minor).toBe(minor);
  });

  it.each(['€10', '10 EUR', '-5'])('%s is NotAnAmount naming the format', async (amount) => {
    const out = await addExpense(d, alice, { ...beer, amount });
    expect(out).toMatchObject({ ok: false, code: 'NotAnAmount' });
    expect(!out.ok && out.message).toContain('use digits like 12.50');
  });

  it('1.234 in EUR is TooManyDecimals', async () => {
    expect(await addExpense(d, alice, { ...beer, amount: '1.234' })).toMatchObject({ ok: false, code: 'TooManyDecimals' });
  });

  it('a huge amount is AmountTooLarge', async () => {
    expect(await addExpense(d, alice, { ...beer, amount: '99999999999999999999' })).toMatchObject({
      ok: false,
      code: 'AmountTooLarge'
    });
  });

  it('XYZ is UnknownCurrency', async () => {
    expect(await addExpense(d, alice, { ...beer, currency: 'XYZ' })).toMatchObject({ ok: false, code: 'UnknownCurrency' });
  });
});

describe('group lookup', () => {
  beforeEach(() => {
    named(home, 'Home', 'flat.groups.test');
    named(office, 'Home office', 'work.groups.test');
    for (const g of [home, office]) auth.connect(alice, g);
    // Only Home and Home office: Household would match "ho" too.
    storage.memberships.get(household)!.delete(alice);
    auth.groupSessions.get(alice)!.delete(household);
  });
  const lookup = async (group: string) => getBalance(d, alice, { group });

  it('home gives Home, an exact name over a substring', async () => {
    expect(await lookup('home')).toMatchObject({ ok: true, group: { id: home, name: 'Home' } });
  });

  it('office gives Home office', async () => {
    expect(await lookup('office')).toMatchObject({ ok: true, group: { id: office } });
  });

  it('ho is Ambiguous with both', async () => {
    const out = await lookup('ho');
    expect(out).toMatchObject({ ok: false, code: 'Ambiguous' });
    expect(!out.ok && out.candidates?.map((g) => g.id).sort()).toEqual([home, office].sort());
  });

  it('takes a DID and a handle with or without @', async () => {
    expect(await lookup(office)).toMatchObject({ ok: true, group: { id: office } });
    expect(await lookup('@WORK.groups.test')).toMatchObject({ ok: true, group: { id: office } });
    expect(await lookup('flat.groups.test')).toMatchObject({ ok: true, group: { id: home } });
  });

  it('NotFound lists every group', async () => {
    const out = await lookup('garden');
    expect(out).toMatchObject({ ok: false, code: 'NotFound' });
    expect(!out.ok && out.candidates?.map((g) => g.id).sort()).toEqual([home, office].sort());
  });
});

describe('not connected', () => {
  const pending = 'did:plc:pending000000000000000000';
  beforeEach(() => named(pending, 'Pending', 'pending.groups.test'));

  it('every tool returns NotConnected with the group link', async () => {
    const url = `${WEB}/groups/${encodeURIComponent(pending)}`;
    for (const out of [await addExpense(d, alice, { ...beer, group: 'pending' }), await getBalance(d, alice, { group: 'pending' })]) {
      expect(out).toMatchObject({ ok: false, code: 'NotConnected' });
      expect(!out.ok && out.candidates?.[0]?.url).toBe(url);
      expect(!out.ok && out.message).toContain(url);
    }
    const listed = await listGroups(d, alice);
    expect(listed.groups.find((g) => g.id === pending)).toEqual({
      id: pending,
      name: 'pending.groups.test',
      handle: 'pending.groups.test',
      connected: false,
      url
    });
  });

  it('NotAMember after the user left', async () => {
    const agent = await auth.personalAgent(alice);
    await storage.leaveGroup({ agent: agent!, user: alice }, household);
    for (const out of [await addExpense(d, alice, beer), await getBalance(d, alice, { group: 'household' })])
      expect(out).toMatchObject({ ok: false, code: 'NotAMember' });
  });
});

describe('listGroups', () => {
  beforeEach(() => named('did:plc:pending000000000000000000', 'Pending', 'pending.groups.test'));

  it('gives connected groups their members and usual currency', async () => {
    const { groups } = await listGroups(d, alice);
    const g = groups.find((x) => x.id === household)!;
    expect(g).toMatchObject({ name: 'Household', handle: 'household.groups.test', connected: true, usualCurrency: 'EUR' });
    expect(g.members).toEqual([
      { did: alice, handle: 'alice.test', displayName: 'Alice' },
      { did: bob, handle: 'bob.test', displayName: 'Bob' },
      { did: carol }
    ]);
  });

  it('gives unconnected groups neither', async () => {
    const g = (await listGroups(d, alice)).groups.find((x) => !x.connected)!;
    expect(g.members).toBeUndefined();
    expect(g.usualCurrency).toBeUndefined();
  });

  it('filters by name or handle', async () => {
    expect((await listGroups(d, alice, 'HOUSE')).groups.map((g) => g.id)).toEqual([household]);
    expect((await listGroups(d, alice, 'pending.groups')).groups.map((g) => g.name)).toEqual(['pending.groups.test']);
    expect((await listGroups(d, alice, 'nothing')).groups).toEqual([]);
  });

  it('lists only connected groups without a personal session', async () => {
    auth.noPersonal.add(alice);
    expect((await listGroups(d, alice)).groups.map((g) => g.id)).toEqual([household]);
  });

  it('lists a group the user left as not connected', async () => {
    const agent = await auth.personalAgent(alice);
    await storage.leaveGroup({ agent: agent!, user: alice }, household);
    const g = (await listGroups(d, alice)).groups.find((x) => x.id === household)!;
    expect(g.connected).toBe(false);
    expect(g.members).toBeUndefined();
    expect(g.usualCurrency).toBeUndefined();
  });

  it('still lists a group whose members cannot be read', async () => {
    vi.spyOn(storage, 'members').mockRejectedValueOnce(new Error('down'));
    const g = (await listGroups(d, alice)).groups.find((x) => x.id === household)!;
    expect(g.connected).toBe(true);
  });
});

describe('getBalance', () => {
  it("gives alice's balance and only the transfers she is in", async () => {
    const out = await getBalance(d, alice, { group: 'household' });
    if (!out.ok) throw new Error(out.code);
    expect(out.balance).toEqual([{ minor: -3000, currency: 'EUR', text: '-30.00 EUR' }]);
    expect(out.transfers).toEqual([
      {
        from: { did: alice, handle: 'alice.test', displayName: 'Alice' },
        to: { did: bob, handle: 'bob.test', displayName: 'Bob' },
        amount: { minor: 3000, currency: 'EUR', text: '30.00 EUR' }
      }
    ]);
  });

  it('gives the payer what they are owed and both transfers', async () => {
    const out = await getBalance(d, bob, { group: 'household' });
    if (!out.ok) throw new Error(out.code);
    expect(out.balance).toEqual([{ minor: 6000, currency: 'EUR', text: '60.00 EUR' }]);
    expect(out.transfers.map((t) => t.from.did).sort()).toEqual([alice, carol].sort());
  });

  it('is empty when even', async () => {
    await added({ ...beer, amount: '30', participants: ['bob.test'] });
    const out = await getBalance(d, alice, { group: 'household' });
    expect(out).toMatchObject({ ok: true, balance: [], transfers: [] });
  });
});
