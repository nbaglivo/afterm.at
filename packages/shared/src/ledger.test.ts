import { describe, expect, it } from 'vitest';
import { a, b, c, expense, payment, revise } from './fixtures.test-util.ts';
import { resolveLedger, usualCurrency } from './ledger.ts';

describe('resolveLedger', () => {
  it('lists expenses and payments with their original as current state', () => {
    const e = expense(1, 900, 'EUR', a, [a, b, c]);
    const p = payment(2, 300, 'EUR', b, a);
    const items = resolveLedger([e, p]);
    expect(items.map((i) => [i.kind, i.uri, i.deleted])).toEqual([
      ['payment', p.uri, false],
      ['expense', e.uri, false]
    ]);
    expect(items[1]!.current).toEqual(e.record);
    expect(items[1]!.history).toHaveLength(1);
  });

  it('takes the latest revision by createdAt, whatever order they arrive in', () => {
    const e = expense(1, 900, 'EUR', a, [a, b, c]);
    const v2 = revise(5, e, 'update', b, { ...(e.record as any), amount: 600, createdBy: b });
    const v3 = revise(9, e, 'update', c, { ...(e.record as any), amount: 300, createdBy: c });
    const [item] = resolveLedger([v3, e, v2]);
    expect((item!.current as any).amount).toBe(300);
    expect(item!.history.map((h) => [h.action, h.createdBy])).toEqual([
      ['create', a],
      ['update', b],
      ['update', c]
    ]);
    expect(item!.updatedAt).toBe(v3.record.createdAt);
  });

  it('hides a deleted item but keeps its history', () => {
    const e = expense(1, 900, 'EUR', a, [a, b, c]);
    const del = revise(3, e, 'delete', b);
    const [item] = resolveLedger([e, del]);
    expect(item!.deleted).toBe(true);
    expect(item!.current).toBeNull();
    expect(item!.history.map((h) => h.action)).toEqual(['create', 'delete']);
  });

  it('lets a later update restore a deleted item', () => {
    const e = expense(1, 900, 'EUR', a, [a, b, c]);
    const del = revise(3, e, 'delete', b);
    const back = revise(4, e, 'update', a, e.record as any);
    const [item] = resolveLedger([e, del, back]);
    expect(item!.deleted).toBe(false);
  });

  it('ignores revisions of unknown subjects, of the wrong kind, or updates without content', () => {
    const e = expense(1, 900, 'EUR', a, [a, b]);
    const p = payment(2, 100, 'EUR', b, a);
    const orphan = revise(3, { ...e, uri: e.uri.replace(/3k\d+$/, '3kmissing') }, 'delete', a);
    const wrongKind = revise(4, e, 'update', a, p.record as any);
    const empty = revise(5, e, 'update', a);
    const items = resolveLedger([e, p, orphan, wrongKind, empty]);
    const item = items.find((i) => i.uri === e.uri)!;
    expect(item.current).toEqual(e.record);
    expect(item.history).toHaveLength(1);
  });

  it('drops records another writer made inconsistent', () => {
    const good = expense(1, 900, 'EUR', a, [a, b]);
    const badAbsolute = expense(2, 900, 'EUR', a, [a, b]);
    (badAbsolute.record as any).split = {
      $type: 'at.afterm.expense#absolute',
      shares: [{ member: a, amount: 100 }]
    };
    const zeroPercent = expense(3, 900, 'EUR', a, [a, b]);
    (zeroPercent.record as any).split = {
      $type: 'at.afterm.expense#percent',
      shares: [{ member: a, basisPoints: 0 }]
    };
    const selfPay = payment(4, 100, 'EUR', a, a);
    expect(resolveLedger([good, badAbsolute, zeroPercent, selfPay]).map((i) => i.uri)).toEqual([good.uri]);
  });

  it('ignores an inconsistent update revision', () => {
    const e = expense(1, 900, 'EUR', a, [a, b]);
    const bad = revise(2, e, 'update', b, {
      ...(e.record as any),
      split: { $type: 'at.afterm.expense#absolute', shares: [{ member: a, amount: 1 }] }
    });
    expect(resolveLedger([e, bad])[0]!.current).toEqual(e.record);
  });

  it('ignores revisions dated in the future, which would pin the state', () => {
    const e = expense(1, 900, 'EUR', a, [a, b]);
    const future = revise(1, e, 'delete', b);
    (future.record as any).createdAt = '2099-01-01T00:00:00.000Z';
    expect(resolveLedger([e, future], { now: '2026-12-05T12:00:00.000Z' })[0]!.deleted).toBe(false);
  });

  it('breaks createdAt ties by revision URI so all readers agree', () => {
    const e = expense(1, 900, 'EUR', a, [a, b]);
    const x = revise(5, e, 'update', a, { ...(e.record as any), amount: 100 });
    const y = revise(5, e, 'update', b, { ...(e.record as any), amount: 200 });
    const one = resolveLedger([e, x, y])[0]!.current as any;
    const two = resolveLedger([y, e, x])[0]!.current as any;
    expect(one.amount).toBe(two.amount);
    expect(one.amount).toBe(200);
  });
});

describe('usualCurrency', () => {
  it('is EUR for an empty ledger', () => {
    expect(usualCurrency([])).toBe('EUR');
  });

  it('is the currency of the newest item by creation, payments included', () => {
    expect(usualCurrency(resolveLedger([expense(1, 900, 'EUR', a, [a, b]), expense(5, 900, 'USD', a, [a, b])]))).toBe('USD');
    expect(usualCurrency(resolveLedger([expense(5, 900, 'USD', a, [a, b]), payment(9, 300, 'GBP', b, a)]))).toBe('GBP');
  });

  it('orders by when an item was added, not when it was last edited', () => {
    const old = expense(1, 900, 'EUR', a, [a, b]);
    const edited = revise(9, old, 'update', a, { ...(old.record as any), currency: 'CHF' });
    expect(usualCurrency(resolveLedger([old, edited, expense(5, 900, 'USD', a, [a, b])]))).toBe('USD');
  });

  it('skips deleted items', () => {
    const usd = expense(5, 900, 'USD', a, [a, b]);
    expect(usualCurrency(resolveLedger([expense(1, 900, 'EUR', a, [a, b]), usd, revise(6, usd, 'delete', a)]))).toBe('EUR');
  });
});
