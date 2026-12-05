import type { Did, Expense, Payment } from './split.ts';
import type { LedgerEntry, Revision } from './ledger.ts';

export const a: Did = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
export const b: Did = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
export const c: Did = 'did:plc:cccccccccccccccccccccccc';
export const group: Did = 'did:plc:group0000000000000000000';

let n = 0;
const at = (minute: number) => `2026-12-05T10:${String(minute).padStart(2, '0')}:00.000Z` as Expense['createdAt'];
const uri = (collection: string) =>
  `at:space/${group}/at.afterm.ledger/self/${group}/${collection}/3k${String(n++).padStart(11, '0')}`;
const cid = () => `bafyrei${String(n).padStart(52, 'a')}`;

export function expense(
  minute: number,
  amount: number,
  currency: string,
  paidBy: Did,
  participants: Did[],
  createdBy: Did = paidBy
): LedgerEntry {
  const record: Expense = {
    $type: 'at.afterm.expense',
    title: 'Something',
    amount,
    currency,
    paidBy,
    split: { $type: 'at.afterm.expense#equal', participants },
    createdBy,
    createdAt: at(minute)
  };
  return { uri: uri('at.afterm.expense'), cid: cid(), record };
}

export function payment(minute: number, amount: number, currency: string, from: Did, to: Did): LedgerEntry {
  const record: Payment = {
    $type: 'at.afterm.payment',
    from,
    to,
    amount,
    currency,
    createdBy: from,
    createdAt: at(minute)
  };
  return { uri: uri('at.afterm.payment'), cid: cid(), record };
}

export function revise(
  minute: number,
  subject: LedgerEntry,
  action: 'update' | 'delete',
  createdBy: Did,
  content?: Expense | Payment
): LedgerEntry {
  const record: Revision = {
    $type: 'at.afterm.revision',
    subject: { uri: subject.uri, cid: subject.cid } as Revision['subject'],
    action,
    createdBy,
    createdAt: at(minute)
  };
  if (content) record.record = content as Revision['record'];
  return { uri: uri('at.afterm.revision'), cid: cid(), record };
}
