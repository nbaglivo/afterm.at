import { describe, expect, it } from 'vitest';
import { a, b, c, expense, payment, revise } from './fixtures.test-util.ts';
import { resolveLedger } from './ledger.ts';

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
