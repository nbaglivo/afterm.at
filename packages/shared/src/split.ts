import type { at } from './lexicon/index.ts';
import { isCurrency } from './money.ts';

export type Expense = at.afterm.expense.Main;
export type Payment = at.afterm.payment.Main;
export type Split = Expense['split'];
export type Did = Expense["paidBy"];
export type Share = { member: Did; amount: number };
/**
 * A refused field: `code` is stable for translating, `params` fill its text,
 * and `message` is the English fallback.
 */
export type FieldError = { field: string; code: string; message: string; params?: Record<string, string | number> };

export const BASIS_POINTS_TOTAL = 10_000;
export const LIMITS = { title: 100, description: 2000, note: 500 } as const;
/** The lexicons' UTF-8 byte caps, beside their grapheme caps. */
export const BYTE_LIMITS = { title: 1000, description: 20000, note: 5000 } as const;
/** Keeps amount × basis points within exact float integers. */
export const MAX_AMOUNT = 1_000_000_000_000;
const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text).length;

const segmenter = new Intl.Segmenter();
export function graphemes(text: string): number {
  let n = 0;
  for (const _ of segmenter.segment(text)) n++;
  return n;
}

const isMinor = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n);

/** The members a split names, in list order. */
export function splitMembers(split: Split): Did[] {
  return split.$type === 'at.afterm.expense#equal'
    ? [...split.participants]
    : split.shares.map((s) => s.member);
}

// Floors each weighted part, then gives the units left one each, in list
// order, to the parts with a positive weight.
function byWeight(amount: number, members: Did[], weights: number[]): Share[] {
  const total = weights.reduce((s, w) => s + w, 0);
  const shares = members.map((member, i) => ({
    member,
    amount: Math.floor((amount * weights[i]!) / total)
  }));
  let left = amount - shares.reduce((s, x) => s + x.amount, 0);
  for (let i = 0; left > 0; i = (i + 1) % shares.length) {
    if (weights[i]! > 0) {
      shares[i]!.amount++;
      left--;
    }
  }
  return shares;
}

/** Each member's part of `amount` in minor units. Assumes a valid split. */
export function allocate(amount: number, split: Split): Share[] {
  switch (split.$type) {
    case 'at.afterm.expense#equal':
      return byWeight(amount, [...split.participants], split.participants.map(() => 1));
    case 'at.afterm.expense#percent':
      return byWeight(
        amount,
        split.shares.map((s) => s.member),
        split.shares.map((s) => s.basisPoints)
      );
    case 'at.afterm.expense#absolute':
      return split.shares.map((s) => ({ member: s.member, amount: s.amount }));
  }
  throw new Error('Unknown split type');
}

export type ExpenseDraft = {
  title: string;
  description?: string;
  amount: number;
  currency: string;
  paidBy?: string;
  split: Split;
};

function validateSplit(amount: number, split: Split, members: readonly string[]): FieldError[] {
  const errors: FieldError[] = [];
  const err = (code: string, message: string) => errors.push({ field: 'split', code, message });
  const named = splitMembers(split);
  if (named.length === 0) err('NoParticipants', 'Pick at least one participant');
  if (new Set(named).size !== named.length) err('DuplicateParticipant', 'A participant is listed twice');
  if (named.some((m) => !members.includes(m))) err('ParticipantNotMember', 'Every participant must be a member');
  if (split.$type === 'at.afterm.expense#percent') {
    if (split.shares.some((s) => !isMinor(s.basisPoints) || s.basisPoints < 0)) {
      err('PercentNotWhole', 'Percentages must be whole basis points');
    } else if (split.shares.reduce((s, x) => s + x.basisPoints, 0) !== BASIS_POINTS_TOTAL) {
      err('PercentsDontAddUp', 'Percentages must add up to exactly 100%');
    }
  }
  if (split.$type === 'at.afterm.expense#absolute') {
    if (split.shares.some((s) => !isMinor(s.amount) || s.amount < 0)) {
      err('SharesNotWhole', 'Shares must be whole minor units');
    } else if (split.shares.reduce((s, x) => s + x.amount, 0) !== amount) {
      err('SharesDontAddUp', 'Shares must add up to exactly the total');
    }
  }
  return errors;
}

/** Cross-field checks Lexicon can't express. `members` are the group's member DIDs. */
export function validateExpense(
  draft: ExpenseDraft & { paidBy: string },
  members: readonly string[]
): FieldError[] {
  const errors: FieldError[] = [];
  const title = draft.title?.trim() ?? '';
  if (!title) errors.push({ field: 'title', code: 'TitleRequired', message: 'A title is required' });
  else if (graphemes(title) > LIMITS.title || bytes(title) > BYTE_LIMITS.title)
    errors.push({ field: 'title', code: 'TitleTooLong', message: `At most ${LIMITS.title} characters`, params: { max: LIMITS.title } });
  if (
    draft.description &&
    (graphemes(draft.description) > LIMITS.description || bytes(draft.description) > BYTE_LIMITS.description)
  )
    errors.push({
      field: 'description',
      code: 'DescriptionTooLong',
      message: `At most ${LIMITS.description} characters`,
      params: { max: LIMITS.description }
    });
  const amountOk = isMinor(draft.amount) && draft.amount > 0 && draft.amount <= MAX_AMOUNT;
  if (!amountOk) errors.push({ field: 'amount', code: 'InvalidAmount', message: 'The amount must be more than zero and not huge' });
  if (!isCurrency(draft.currency))
    errors.push({ field: 'currency', code: 'UnknownCurrency', message: 'Unknown ISO 4217 currency code' });
  if (!members.includes(draft.paidBy))
    errors.push({ field: 'paidBy', code: 'PayerNotMember', message: 'The payer must be a member' });
  if (amountOk) errors.push(...validateSplit(draft.amount, draft.split, members));
  return errors;
}

export type PaymentDraft = {
  from?: string;
  to: string;
  amount: number;
  currency: string;
  note?: string;
};

export function validatePayment(
  draft: PaymentDraft & { from: string },
  members: readonly string[]
): FieldError[] {
  const errors: FieldError[] = [];
  if (!members.includes(draft.from)) errors.push({ field: 'from', code: 'PayerNotMember', message: 'The payer must be a member' });
  if (!members.includes(draft.to)) errors.push({ field: 'to', code: 'RecipientNotMember', message: 'The recipient must be a member' });
  else if (draft.to === draft.from)
    errors.push({ field: 'to', code: 'RecipientIsPayer', message: 'The recipient must differ from the payer' });
  if (!isMinor(draft.amount) || draft.amount <= 0 || draft.amount > MAX_AMOUNT)
    errors.push({ field: 'amount', code: 'InvalidAmount', message: 'The amount must be more than zero and not huge' });
  if (!isCurrency(draft.currency))
    errors.push({ field: 'currency', code: 'UnknownCurrency', message: 'Unknown ISO 4217 currency code' });
  if (draft.note && (graphemes(draft.note) > LIMITS.note || bytes(draft.note) > BYTE_LIMITS.note))
    errors.push({ field: 'note', code: 'NoteTooLong', message: `At most ${LIMITS.note} characters`, params: { max: LIMITS.note } });
  return errors;
}

export type Author = { createdBy: string; createdAt: string; members: readonly string[] };
export type Built<T> = { ok: true; record: T } | { ok: false; errors: FieldError[] };

/** A validated expense record; the payer defaults to its author. */
export function buildExpense(draft: ExpenseDraft, author: Author): Built<Expense> {
  const full = { ...draft, title: draft.title?.trim(), paidBy: draft.paidBy || author.createdBy };
  const errors = validateExpense(full, author.members);
  if (errors.length) return { ok: false, errors };
  const record: Expense = {
    $type: 'at.afterm.expense',
    title: full.title,
    amount: full.amount,
    currency: full.currency,
    paidBy: full.paidBy as Expense['paidBy'],
    split: full.split,
    createdBy: author.createdBy as Expense['createdBy'],
    createdAt: author.createdAt as Expense['createdAt']
  };
  if (full.description) record.description = full.description;
  return { ok: true, record };
}

/** A validated payment record; the payer defaults to its author. */
export function buildPayment(draft: PaymentDraft, author: Author): Built<Payment> {
  const full = { ...draft, from: draft.from || author.createdBy };
  const errors = validatePayment(full, author.members);
  if (errors.length) return { ok: false, errors };
  const record: Payment = {
    $type: 'at.afterm.payment',
    from: full.from as Payment['from'],
    to: full.to as Payment['to'],
    amount: full.amount,
    currency: full.currency,
    createdBy: author.createdBy as Payment['createdBy'],
    createdAt: author.createdAt as Payment['createdAt']
  };
  if (full.note) record.note = full.note;
  return { ok: true, record };
}

/**
 * The cross-field rules on a stored record, without the roster (people may
 * have left since). Records from another writer that fail are not counted.
 */
export function isConsistent(record: Expense | Payment): boolean {
  if (record.$type === 'at.afterm.expense') {
    if (!record.split || !Array.isArray((record.split as any).participants ?? (record.split as any).shares)) return false;
    const people = [record.paidBy, ...splitMembers(record.split)];
    return validateExpense(record, people).length === 0;
  }
  return validatePayment(record, [record.from, record.to]).length === 0;
}
