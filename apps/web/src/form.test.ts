import { describe, expect, it } from 'vitest';
import { emptyExpenseForm, expenseFromForm, expenseToForm, paymentFromForm, percentToBasisPoints } from './form.ts';

const a = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const b = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const c = 'did:plc:cccccccccccccccccccccccc';
const members = [a, b, c];

describe('percentToBasisPoints', () => {
  it('reads up to two decimals', () => {
    expect(percentToBasisPoints('33.33')).toBe(3333);
    expect(percentToBasisPoints('50')).toBe(5000);
    expect(percentToBasisPoints('0,5')).toBe(50);
    expect(percentToBasisPoints('33.333')).toBeNull();
    expect(percentToBasisPoints('x')).toBeNull();
  });
});

describe('expenseFromForm', () => {
  it('builds an equal split among the ticked members, in member order, with a preview', () => {
    const form = { ...emptyExpenseForm(b, members), title: 'Dinner', amount: '10' };
    const out = expenseFromForm(form, members);
    expect(out.errors).toEqual([]);
    expect(out.draft).toMatchObject({
      title: 'Dinner',
      amount: 1000,
      currency: 'EUR',
      paidBy: b,
      split: { $type: 'at.afterm.expense#equal', participants: [a, b, c] }
    });
    expect(out.preview.map((p) => p.amount)).toEqual([334, 333, 333]);
  });

  it('uses the currency decimals (JPY has none)', () => {
    const form = { ...emptyExpenseForm(a, members), title: 'Ramen', amount: '1000', currency: 'JPY' };
    expect(expenseFromForm(form, members).draft?.amount).toBe(1000);
    expect(expenseFromForm({ ...form, amount: '10.5' }, members).errors).toContainEqual(
      expect.objectContaining({ field: 'amount', code: 'TooManyDecimals', params: { currency: 'JPY', decimals: 0 } })
    );
  });

  it('reports percentages that do not add up to 100', () => {
    const form = {
      ...emptyExpenseForm(a, members),
      title: 'Hotel',
      amount: '100',
      splitType: 'percent' as const,
      percents: { [a]: '50', [b]: '30', [c]: '10' }
    };
    expect(expenseFromForm(form, members).errors).toContainEqual(
      expect.objectContaining({ field: 'split', code: 'PercentsDontAddUp' })
    );
    expect(expenseFromForm({ ...form, percents: { [a]: '33.333' } }, members).errors).toContainEqual(
      expect.objectContaining({ field: 'split', code: 'PercentDecimals' })
    );
    expect(expenseFromForm({ ...form, currency: 'XYZ' }, members).errors).toContainEqual(
      expect.objectContaining({ field: 'currency', code: 'UnknownCurrency' })
    );
    expect(
      expenseFromForm({ ...form, splitType: 'absolute', absolutes: { [a]: 'x' } }, members).errors
    ).toContainEqual(expect.objectContaining({ field: 'split', code: 'InvalidShare' }));
  });

  it('builds absolute shares for a subset', () => {
    const form = {
      ...emptyExpenseForm(a, members),
      title: 'Taxi',
      amount: '4',
      splitType: 'absolute' as const,
      participants: [a, b],
      absolutes: { [a]: '3', [b]: '1' }
    };
    const out = expenseFromForm(form, members);
    expect(out.errors).toEqual([]);
    expect(out.draft?.split).toEqual({
      $type: 'at.afterm.expense#absolute',
      shares: [
        { member: a, amount: 300 },
        { member: b, amount: 100 }
      ]
    });
  });

  it('keeps an existing expense participant order when editing', () => {
    const original = {
      $type: 'at.afterm.expense',
      title: 'Old',
      amount: 1000,
      currency: 'EUR',
      paidBy: a,
      split: { $type: 'at.afterm.expense#equal', participants: [c, a, b] },
      createdBy: a,
      createdAt: ''
    } as any;
    const form = { ...expenseToForm(original, members), title: 'Old, renamed' };
    expect(expenseFromForm(form, members).draft?.split).toEqual(original.split);
  });

  it('round-trips an existing expense for editing', () => {
    const form = {
      ...emptyExpenseForm(a, members),
      title: 'Hotel',
      amount: '100',
      splitType: 'percent' as const,
      percents: { [a]: '33.33', [b]: '33.33', [c]: '33.34' }
    };
    const { draft } = expenseFromForm(form, members);
    const back = expenseToForm({ ...draft!, $type: 'at.afterm.expense', createdBy: a, createdAt: '' } as any, members);
    expect(expenseFromForm(back, members).draft).toEqual(draft);
  });
});

describe('paymentFromForm', () => {
  it('parses the amount and keeps the payer', () => {
    const out = paymentFromForm({ from: b, to: a, amount: '2.5', currency: 'EUR', note: '' }, members);
    expect(out.errors).toEqual([]);
    expect(out.draft).toEqual({ from: b, to: a, amount: 250, currency: 'EUR' });
  });

  it('refuses paying yourself', () => {
    const out = paymentFromForm({ from: a, to: a, amount: '1', currency: 'EUR', note: '' }, members);
    expect(out.errors).toContainEqual(expect.objectContaining({ field: 'to', code: 'RecipientIsPayer' }));
  });
});
