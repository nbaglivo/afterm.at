import { describe, expect, it } from 'vitest';
import { resolveLedger } from './ledger.ts';
import { historyKey, pendingStatus, participants, shareOf, type ConfirmationRow } from './history.ts';
import type { Expense } from './split.ts';
import { a, b, c, expense, group, payment, revise } from './fixtures.test-util.ts';

const row = (item: { uri: string; cid: string }, user: string, over: Partial<ConfirmationRow> = {}): ConfirmationRow => ({
  group,
  uri: item.uri,
  user,
  cid: item.cid,
  historyUri: 'at://did:plc:x/at.afterm.historyEntry/3k1',
  confirmedAt: '2026-12-05T11:00:00.000Z',
  ...over
});

const one = (entries: ReturnType<typeof expense>[]) => resolveLedger(entries, { now: '2026-12-06T00:00:00.000Z' })[0]!;

describe('versionCid', () => {
  it('each history step carries its entry cid', () => {
    const e = expense(0, 100, 'EUR', a, [a, b]);
    const edit = revise(1, e, 'update', a, { ...(e.record as Expense), amount: 200 });
    expect(one([e, edit]).history.map((s) => s.cid)).toEqual([e.cid, edit.cid]);
  });

  it('is the original cid without revisions, the latest revision cid after an edit or delete', () => {
    const e = expense(0, 100, 'EUR', a, [a, b]);
    expect(one([e]).versionCid).toBe(e.cid);
    const edit = revise(1, e, 'update', a, { ...(e.record as Expense), amount: 200 });
    expect(one([e, edit]).versionCid).toBe(edit.cid);
    const del = revise(2, e, 'delete', a);
    expect(one([e, edit, del]).versionCid).toBe(del.cid);
  });
});

describe('participants and shareOf', () => {
  it('participants: payer first, then split members, no duplicates', () => {
    const e = expense(0, 100, 'EUR', c, [a, c, b]).record as Expense;
    expect(participants(e)).toEqual([c, a, b]);
  });
  it('shareOf: 100 equal between a and b gives 50 each, 0 for c', () => {
    const e = expense(0, 100, 'EUR', a, [a, b]).record as Expense;
    expect(shareOf(e, a)).toBe(50);
    expect(shareOf(e, b)).toBe(50);
    expect(shareOf(e, c)).toBe(0);
  });
});

describe('pendingStatus', () => {
  const e = expense(0, 100, 'EUR', a, [a, b]);

  it('participant without row is unconfirmed', () => {
    expect(pendingStatus(one([e]), b, undefined)).toBe('unconfirmed');
  });
  it('row with current cid is null', () => {
    const item = one([e]);
    expect(pendingStatus(item, b, row(e, b))).toBeNull();
  });
  it('participant with a row of an old cid is changed', () => {
    const edit = revise(1, e, 'update', a, { ...(e.record as Expense), amount: 200 });
    const item = one([e, edit]);
    expect(pendingStatus(item, b, row(e, b))).toBe('changed');
  });
  it('deleted with historyUri and old cid is removed', () => {
    const item = one([e, revise(1, e, 'delete', a)]);
    expect(pendingStatus(item, b, row(e, b))).toBe('removed');
  });
  it('deleted with null historyUri is null', () => {
    const item = one([e, revise(1, e, 'delete', a)]);
    expect(pendingStatus(item, b, row(e, b, { historyUri: null }))).toBeNull();
  });
  it('no longer a participant: removed with historyUri, null without', () => {
    const edit = revise(1, e, 'update', a, { ...(e.record as Expense), split: { $type: 'at.afterm.expense#equal', participants: [a] } });
    const item = one([e, edit]);
    expect(pendingStatus(item, b, row(e, b))).toBe('removed');
    expect(pendingStatus(item, b, row(e, b, { historyUri: null }))).toBeNull();
  });
  describe('after the removal was acknowledged', () => {
    const removeB = { ...(e.record as Expense), split: { $type: 'at.afterm.expense#equal' as const, participants: [a] } };
    const edit = revise(1, e, 'update', a, removeB);

    it('a later edit that still leaves them out is null', () => {
      const again = revise(2, e, 'update', a, { ...removeB, amount: 300 });
      expect(pendingStatus(one([e, edit, again]), b, row(edit, b))).toBeNull();
    });
    it('a later delete is null', () => {
      const del = revise(2, e, 'delete', a);
      expect(pendingStatus(one([e, edit, del]), b, row(edit, b))).toBeNull();
    });
  });
  it('confirmed, then edited and deleted, is still removed', () => {
    const edit = revise(1, e, 'update', a, { ...(e.record as Expense), amount: 200 });
    const del = revise(2, e, 'delete', a);
    expect(pendingStatus(one([e, edit, del]), b, row(edit, b))).toBe('removed');
    expect(pendingStatus(one([e, edit, del]), b, row(e, b))).toBe('removed');
  });
  it('a confirmed cid not in the history keeps the old answer: removed', () => {
    const item = one([e, revise(1, e, 'delete', a)]);
    expect(pendingStatus(item, b, row(e, b, { cid: 'unknown' }))).toBe('removed');
  });
  it('deleted and never confirmed is null', () => {
    const item = one([e, revise(1, e, 'delete', a)]);
    expect(pendingStatus(item, b, undefined)).toBeNull();
  });
  it('a payment item is null', () => {
    const p = payment(0, 100, 'EUR', a, b);
    expect(pendingStatus(one([p]), b, undefined)).toBeNull();
  });
  it('a non-participant without row is null', () => {
    expect(pendingStatus(one([e]), c, undefined)).toBeNull();
  });
});

describe('historyKey', () => {
  it('is the last path segment', () => {
    expect(historyKey('at://did:plc:g/at.afterm.expense/3lxyz')).toBe('3lxyz');
  });
});
