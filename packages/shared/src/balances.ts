import { liveItems, type LedgerItem } from './ledger.ts';
import { allocate, type Expense, type Payment } from './split.ts';

/** Net balance per currency per member DID, in minor units: positive is owed, negative owes. */
export type Balances = Record<string, Record<string, number>>;

/** Recomputed from the current state every time; never stored. */
export function computeBalances(items: readonly LedgerItem[]): Balances {
  const balances: Balances = {};
  const add = (currency: string, member: string, delta: number) => {
    const book = (balances[currency] ??= {});
    book[member] = (book[member] ?? 0) + delta;
  };
  for (const item of liveItems(items)) {
    if (item.kind === 'expense') {
      const e = item.current as Expense;
      add(e.currency, e.paidBy, e.amount);
      for (const share of allocate(e.amount, e.split)) add(e.currency, share.member, -share.amount);
    } else {
      const p = item.current as Payment;
      add(p.currency, p.from, p.amount);
      add(p.currency, p.to, -p.amount);
    }
  }
  return balances;
}

/** What a member owes and is owed in total, per currency. */
export function totalsFor(balances: Balances, member: string): Record<string, { owes: number; owed: number }> {
  const totals: Record<string, { owes: number; owed: number }> = {};
  for (const [currency, book] of Object.entries(balances)) {
    const net = book[member] ?? 0;
    if (net !== 0) totals[currency] = { owes: Math.max(0, -net), owed: Math.max(0, net) };
  }
  return totals;
}
