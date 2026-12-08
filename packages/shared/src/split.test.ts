import { describe, expect, it } from 'vitest';
import { type Did, allocate, buildExpense, buildPayment, validateExpense, validatePayment } from './split.ts';

const a: Did = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const b: Did = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const c: Did = 'did:plc:cccccccccccccccccccccccc';
const d: Did = 'did:plc:dddddddddddddddddddddddd';
const members = [a, b, c, d];
const now = '2026-12-05T10:00:00.000Z';

const equal = (...participants: Did[]) => ({
  $type: 'at.afterm.expense#equal' as const,
  participants
});
const percent = (...shares: [Did, number][]) => ({
  $type: 'at.afterm.expense#percent' as const,
  shares: shares.map(([member, basisPoints]) => ({ member, basisPoints }))
});
const absolute = (...shares: [Did, number][]) => ({
  $type: 'at.afterm.expense#absolute' as const,
  shares: shares.map(([member, amount]) => ({ member, amount }))
});

describe('allocate', () => {
  it('splits 10 EUR in three as 3.34, 3.33, 3.33 in list order', () => {
    expect(allocate(1000, equal(a, b, c))).toEqual([
      { member: a, amount: 334 },
      { member: b, amount: 333 },
      { member: c, amount: 333 }
    ]);
    expect(allocate(1000, equal(c, b, a))[0]).toEqual({ member: c, amount: 334 });
  });

  it('gives each leftover unit to the next participant', () => {
    expect(allocate(1001, equal(a, b, c)).map((s) => s.amount)).toEqual([334, 334, 333]);
  });

  it('splits JPY (0 decimals) and KWD (3 decimals) in minor units', () => {
    expect(allocate(1000, equal(a, b, c)).map((s) => s.amount)).toEqual([334, 333, 333]);
    expect(allocate(10_000, equal(a, b, c)).map((s) => s.amount)).toEqual([3334, 3333, 3333]);
  });

  it('splits by basis points, leftovers in list order', () => {
    expect(allocate(1000, percent([a, 3333], [b, 3333], [c, 3334])).map((s) => s.amount)).toEqual([
      334, 333, 333
    ]);
    expect(allocate(1000, percent([a, 5000], [b, 2500], [c, 2500])).map((s) => s.amount)).toEqual([
      500, 250, 250
    ]);
  });

  it('never gives leftovers to a 0% share', () => {
    expect(allocate(1, percent([a, 0], [b, 5000], [c, 5000])).map((s) => s.amount)).toEqual([0, 1, 0]);
  });

  it('keeps absolute shares as given', () => {
    expect(allocate(400, absolute([a, 200], [b, 100], [c, 100])).map((s) => s.amount)).toEqual([
      200, 100, 100
    ]);
  });

  it('always adds up to the amount', () => {
    for (const amount of [1, 7, 99, 1000, 12345]) {
      for (const split of [equal(a, b, c), percent([a, 1], [b, 4999], [c, 5000])]) {
        expect(allocate(amount, split).reduce((s, x) => s + x.amount, 0)).toBe(amount);
      }
    }
  });
});

const draft = {
  title: 'Taxi',
  amount: 1000,
  currency: 'EUR',
  split: equal(a, b)
};

describe('validateExpense', () => {
  it('accepts a split among a subset of members', () => {
    expect(validateExpense({ ...draft, paidBy: a }, members)).toEqual([]);
  });

  it('rejects basis points that do not add up to 10000', () => {
    const errors = validateExpense({ ...draft, paidBy: a, split: percent([a, 5000], [b, 4000]) }, members);
    expect(errors).toContainEqual(expect.objectContaining({ field: 'split', code: 'PercentsDontAddUp' }));
  });

  it('rejects absolute shares that do not add up to the amount', () => {
    const errors = validateExpense({ ...draft, paidBy: a, split: absolute([a, 500], [b, 400]) }, members);
    expect(errors).toContainEqual(expect.objectContaining({ field: 'split', code: 'SharesDontAddUp' }));
  });

  it('rejects non-members as payer or participants, and duplicates', () => {
    const stranger: Did = 'did:plc:zzzzzzzzzzzzzzzzzzzzzzzz';
    expect(validateExpense({ ...draft, paidBy: stranger }, members)).toContainEqual(
      expect.objectContaining({ field: 'paidBy', code: 'PayerNotMember' })
    );
    expect(validateExpense({ ...draft, paidBy: a, split: equal(a, stranger) }, members)).toContainEqual(
      expect.objectContaining({ field: 'split', code: 'ParticipantNotMember' })
    );
    expect(validateExpense({ ...draft, paidBy: a, split: equal(a, a) }, members)).toContainEqual(
      expect.objectContaining({ field: 'split', code: 'DuplicateParticipant' })
    );
  });

  it('rejects unknown currencies, bad amounts, empty or long titles', () => {
    const v = (patch: object) => validateExpense({ ...draft, paidBy: a, ...patch }, members);
    expect(v({ currency: 'XYZ' })).toContainEqual(expect.objectContaining({ field: 'currency', code: 'UnknownCurrency' }));
    expect(v({ amount: 0 })).toContainEqual(expect.objectContaining({ field: 'amount', code: 'InvalidAmount' }));
    expect(v({ amount: 1.5 })).toContainEqual(expect.objectContaining({ field: 'amount', code: 'InvalidAmount' }));
    expect(v({ title: '  ' })).toContainEqual(expect.objectContaining({ field: 'title', code: 'TitleRequired' }));
    expect(v({ title: 'x'.repeat(101) })).toContainEqual(
      expect.objectContaining({ field: 'title', code: 'TitleTooLong', params: { max: 100 } })
    );
    expect(v({ description: 'x'.repeat(2001) })).toContainEqual(
      expect.objectContaining({ field: 'description', code: 'DescriptionTooLong', params: { max: 2000 } })
    );
  });

  it('rejects text over the lexicon byte limits even when graphemes fit', () => {
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}';
    const v = (patch: object) => validateExpense({ ...draft, paidBy: a, ...patch }, members);
    expect(v({ title: family.repeat(60) })).toContainEqual(expect.objectContaining({ field: 'title' }));
    expect(
      validatePayment({ from: a, to: b, amount: 1, currency: 'EUR', note: family.repeat(250) }, members)
    ).toContainEqual(expect.objectContaining({ field: 'note', code: 'NoteTooLong' }));
  });

  it('rejects amounts above the safe ceiling', () => {
    expect(validateExpense({ ...draft, paidBy: a, amount: 1e13 }, members)).toContainEqual(
      expect.objectContaining({ field: 'amount' })
    );
  });

  it('rejects shares that are not whole units', () => {
    expect(validateExpense({ ...draft, paidBy: a, split: percent([a, 5000.5], [b, 4999.5]) }, members)).toContainEqual(
      expect.objectContaining({ field: 'split', code: 'PercentNotWhole' })
    );
    expect(validateExpense({ ...draft, paidBy: a, split: absolute([a, 500.5], [b, 499.5]) }, members)).toContainEqual(
      expect.objectContaining({ field: 'split', code: 'SharesNotWhole' })
    );
  });

  it('rejects an empty split', () => {
    expect(validateExpense({ ...draft, paidBy: a, split: equal() }, members)).toContainEqual(
      expect.objectContaining({ field: 'split', code: 'NoParticipants' })
    );
  });
});

describe('buildExpense', () => {
  it('defaults the payer to the person adding the expense', () => {
    const result = buildExpense(draft, { createdBy: b, createdAt: now, members });
    expect(result.ok && result.record.paidBy).toBe(b);
    expect(result.ok && result.record).toMatchObject({
      $type: 'at.afterm.expense',
      createdBy: b,
      createdAt: now
    });
  });

  it('keeps an explicit payer', () => {
    const result = buildExpense({ ...draft, paidBy: c }, { createdBy: b, createdAt: now, members });
    expect(result.ok && result.record.paidBy).toBe(c);
  });

  it('returns the errors of an invalid expense', () => {
    const result = buildExpense({ ...draft, amount: -1 }, { createdBy: b, createdAt: now, members });
    expect(result.ok).toBe(false);
  });
});

describe('payments', () => {
  it('defaults the payer to the person recording it', () => {
    const result = buildPayment(
      { to: a, amount: 500, currency: 'EUR' },
      { createdBy: b, createdAt: now, members }
    );
    expect(result.ok && result.record).toMatchObject({ $type: 'at.afterm.payment', from: b, to: a });
  });

  it('lets someone record a payment between two other members', () => {
    const result = buildPayment(
      { from: c, to: d, amount: 500, currency: 'EUR' },
      { createdBy: a, createdAt: now, members }
    );
    expect(result.ok && result.record).toMatchObject({ from: c, to: d, createdBy: a });
  });

  it('rejects paying yourself, non-members, bad amounts and long notes', () => {
    const p = { from: a, to: b, amount: 500, currency: 'EUR' };
    expect(validatePayment({ ...p, to: a }, members)).toContainEqual(
      expect.objectContaining({ field: 'to', code: 'RecipientIsPayer' })
    );
    expect(validatePayment({ ...p, to: 'did:plc:zzzzzzzzzzzzzzzzzzzzzzzz' }, members)).toContainEqual(
      expect.objectContaining({ field: 'to', code: 'RecipientNotMember' })
    );
    expect(validatePayment({ ...p, from: 'did:plc:zzzzzzzzzzzzzzzzzzzzzzzz' }, members)).toContainEqual(
      expect.objectContaining({ field: 'from', code: 'PayerNotMember' })
    );
    expect(validatePayment({ ...p, amount: 0 }, members)).toContainEqual(
      expect.objectContaining({ field: 'amount', code: 'InvalidAmount' })
    );
    expect(validatePayment({ ...p, note: 'x'.repeat(501) }, members)).toContainEqual(
      expect.objectContaining({ field: 'note', code: 'NoteTooLong', params: { max: 500 } })
    );
    expect(validatePayment(p, members)).toEqual([]);
  });
});
