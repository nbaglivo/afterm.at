import type { Balances } from './balances.ts';

export type Transfer = { currency: string; from: string; to: string; amount: number };

type Party = { member: string; amount: number };
const largestFirst = (x: Party, y: Party) =>
  y.amount - x.amount || (x.member < y.member ? -1 : x.member > y.member ? 1 : 0);

/**
 * Simplified debts per currency: repeatedly the largest debtor pays the
 * largest creditor as much as either can. At most n-1 transfers per currency.
 */
export function settle(balances: Balances): Transfer[] {
  const transfers: Transfer[] = [];
  for (const currency of Object.keys(balances).sort()) {
    const book = balances[currency]!;
    const debtors = Object.entries(book)
      .filter(([, v]) => v < 0)
      .map(([member, v]) => ({ member, amount: -v }));
    const creditors = Object.entries(book)
      .filter(([, v]) => v > 0)
      .map(([member, v]) => ({ member, amount: v }));
    while (debtors.length && creditors.length) {
      debtors.sort(largestFirst);
      creditors.sort(largestFirst);
      const debtor = debtors[0]!;
      const creditor = creditors[0]!;
      const amount = Math.min(debtor.amount, creditor.amount);
      transfers.push({ currency, from: debtor.member, to: creditor.member, amount });
      debtor.amount -= amount;
      creditor.amount -= amount;
      if (debtor.amount === 0) debtors.shift();
      if (creditor.amount === 0) creditors.shift();
    }
  }
  return transfers;
}
