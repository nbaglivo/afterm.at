import { describe, expect, it } from 'vitest';
import { computeBalances } from './balances.ts';
import { a, b, c, expense, payment, revise } from './fixtures.test-util.ts';
import { resolveLedger } from './ledger.ts';
import { settle } from './settle.ts';

const balancesOf = (...entries: Parameters<typeof resolveLedger>[0]) =>
  computeBalances(resolveLedger(entries));

describe('computeBalances', () => {
  it('credits the payer and debits each participant', () => {
    expect(balancesOf(expense(1, 900, 'EUR', a, [a, b, c]))).toEqual({
      EUR: { [a]: 600, [b]: -300, [c]: -300 }
    });
  });

  it('keeps currencies apart', () => {
    const balances = balancesOf(expense(1, 900, 'EUR', a, [a, b, c]), expense(2, 3000, 'JPY', b, [a, b]));
    expect(balances).toEqual({
      EUR: { [a]: 600, [b]: -300, [c]: -300 },
      JPY: { [a]: -1500, [b]: 1500 }
    });
  });

  it('settles debts fully or partly with payments', () => {
    const e = expense(1, 900, 'EUR', a, [a, b, c]);
    expect(balancesOf(e, payment(2, 300, 'EUR', b, a), payment(3, 100, 'EUR', c, a))).toEqual({
      EUR: { [a]: 200, [b]: 0, [c]: -200 }
    });
  });

  it('reflects an edited expense', () => {
    const e = expense(1, 900, 'EUR', a, [a, b, c]);
    const edit = revise(2, e, 'update', b, {
      ...(e.record as any),
      amount: 600,
      split: { $type: 'at.afterm.expense#equal', participants: [a, b] }
    });
    expect(balancesOf(e, edit)).toEqual({ EUR: { [a]: 300, [b]: -300 } });
  });

  it('drops a deleted expense', () => {
    const e = expense(1, 900, 'EUR', a, [a, b, c]);
    const keep = expense(2, 200, 'EUR', b, [a, b]);
    expect(balancesOf(e, keep, revise(3, e, 'delete', c))).toEqual({ EUR: { [a]: -100, [b]: 100 } });
  });

  it('keeps counting a member who has left', () => {
    // Balances read only the ledger, never the roster.
    expect(balancesOf(expense(1, 200, 'EUR', c, [a, c]))).toEqual({ EUR: { [a]: -100, [c]: 100 } });
  });
});

describe('settle', () => {
  it('matches the largest debtor with the largest creditor, per currency', () => {
    const balances = balancesOf(
      expense(1, 900, 'EUR', a, [a, b, c]),
      expense(2, 3000, 'JPY', b, [a, b]),
      expense(3, 300, 'EUR', b, [b, c])
    );
    // EUR: a +600, b -300 + 150 = -150, c -300 - 150 = -450
    expect(settle(balances)).toEqual([
      { currency: 'EUR', from: c, to: a, amount: 450 },
      { currency: 'EUR', from: b, to: a, amount: 150 },
      { currency: 'JPY', from: a, to: b, amount: 1500 }
    ]);
  });

  it('uses at most n-1 transfers and zeroes every balance', () => {
    const balances = { USD: { [a]: 700, [b]: -200, [c]: -500 } };
    const transfers = settle(balances);
    expect(transfers.length).toBeLessThanOrEqual(2);
    const net: Record<string, number> = { ...balances.USD };
    for (const t of transfers) {
      net[t.from]! += t.amount;
      net[t.to]! -= t.amount;
    }
    expect(Object.values(net).every((v) => v === 0)).toBe(true);
  });

  it('returns nothing when everyone is settled', () => {
    expect(settle({ EUR: { [a]: 0, [b]: 0 } })).toEqual([]);
  });
});
