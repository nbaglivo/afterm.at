import { describe, expect, it } from 'vitest';
import { at } from './lexicon/index.ts';
import { ledgerSpace } from './ledgerSpace.ts';

const alice = 'did:plc:alice000000000000000000';
const bob = 'did:plc:bob00000000000000000000';
const now = '2026-12-05T10:00:00.000Z';

const expense = {
  $type: 'at.afterm.expense',
  title: 'Taxi',
  amount: 1000,
  currency: 'EUR',
  paidBy: alice,
  split: { $type: 'at.afterm.expense#equal', participants: [alice, bob] },
  createdBy: alice,
  createdAt: now
};

describe('generated lexicon validators', () => {
  it('accepts a valid expense', () => {
    expect(at.afterm.expense.$safeParse(expense).success).toBe(true);
  });

  it('rejects a zero amount and a long currency code', () => {
    expect(at.afterm.expense.$safeParse({ ...expense, amount: 0 }).success).toBe(false);
    expect(at.afterm.expense.$safeParse({ ...expense, currency: 'EURO' }).success).toBe(false);
  });

  it('rejects basis points above 10000', () => {
    const split = {
      $type: 'at.afterm.expense#percent',
      shares: [{ member: alice, basisPoints: 10001 }]
    };
    expect(at.afterm.expense.$safeParse({ ...expense, split }).success).toBe(false);
  });

  it('accepts a payment and a delete revision', () => {
    const payment = {
      $type: 'at.afterm.payment',
      from: bob,
      to: alice,
      amount: 500,
      currency: 'EUR',
      createdBy: bob,
      createdAt: now
    };
    expect(at.afterm.payment.$safeParse(payment).success).toBe(true);
    const revision = {
      $type: 'at.afterm.revision',
      subject: {
        uri: `at:space/did:plc:group0000000000000000000/at.afterm.ledger/self/did:plc:group0000000000000000000/at.afterm.payment/3kabc`,
        cid: 'bafyreidfayvfuwqa7qlnopdjiqrxzs6blmoeu4rujcjtnci5beludirz2a'
      },
      action: 'delete',
      createdBy: alice,
      createdAt: now
    };
    expect(at.afterm.revision.$safeParse(revision).success).toBe(true);
  });

  it('accepts a preferences record with a language', () => {
    const prefs = { $type: 'at.afterm.preferences', language: 'es', createdAt: now };
    expect(at.afterm.preferences.$safeParse(prefs).success).toBe(true);
    expect(at.afterm.preferences.$safeParse({ ...prefs, createdAt: undefined }).success).toBe(false);
  });

  it('declares the ledger space type', () => {
    expect(ledgerSpace.spaceType).toBe('at.afterm.ledger');
  });
});
