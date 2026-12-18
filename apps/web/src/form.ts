import { AmountError, currencyDecimals, formatAmount, isCurrency, parseAmount } from '@afterm.at/shared/money';
import {
  type Did,
  type Expense,
  type ExpenseDraft,
  type FieldError,
  type Payment,
  type PaymentDraft,
  type Share,
  allocate,
  validateExpense,
  validatePayment
} from '@afterm.at/shared/split';

export type SplitType = 'equal' | 'percent' | 'absolute';

export type ExpenseForm = {
  title: string;
  description: string;
  amount: string;
  currency: string;
  paidBy: string;
  splitType: SplitType;
  /** Who shares it; kept in member order, which decides who gets leftover units. */
  participants: string[];
  percents: Record<string, string>;
  absolutes: Record<string, string>;
};

export function emptyExpenseForm(me: string, members: string[], currency = 'EUR'): ExpenseForm {
  return {
    title: '',
    description: '',
    amount: '',
    currency,
    paidBy: me,
    splitType: 'equal',
    participants: [...members],
    percents: {},
    absolutes: {}
  };
}

/** "33.33" → 3333 basis points; null if not a percentage with at most two decimals. */
export function percentToBasisPoints(input: string): number | null {
  const m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(input.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

const basisPointsToPercent = (bp: number) => {
  const whole = Math.floor(bp / 100);
  const frac = bp % 100;
  return frac ? `${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}` : String(whole);
};

const minorToInput = (minor: number, currency: string) => {
  const formatted = formatAmount(minor, currency);
  return formatted.slice(0, formatted.lastIndexOf(' '));
};

const amountError = (e: unknown): FieldError =>
  e instanceof AmountError
    ? { field: 'amount', code: e.code, message: e.message, params: e.params }
    : { field: 'amount', code: 'NotAnAmount', message: (e as Error).message };

export type FormResult<D> = { draft: D | null; errors: FieldError[] };

export function expenseFromForm(
  form: ExpenseForm,
  members: string[]
): FormResult<ExpenseDraft & { paidBy: string }> & { preview: Share[] } {
  const errors: FieldError[] = [];
  const currency = form.currency.trim().toUpperCase();
  let amount = NaN;
  if (!isCurrency(currency)) errors.push({ field: 'currency', code: 'UnknownCurrency', message: 'Unknown ISO 4217 currency code' });
  else {
    try {
      amount = parseAmount(form.amount, currency);
    } catch (e) {
      errors.push(amountError(e));
    }
  }
  // List order decides who gets leftover units: keep the form's order, so
  // re-saving an expense never moves a cent.
  const people = form.participants.filter((p, i, all) => all.indexOf(p) === i) as Did[];

  let split: Expense['split'];
  if (form.splitType === 'equal') {
    split = { $type: 'at.afterm.expense#equal', participants: people };
  } else if (form.splitType === 'percent') {
    const shares = people.map((member) => ({ member, basisPoints: percentToBasisPoints(form.percents[member] ?? '0') }));
    if (shares.some((s) => s.basisPoints === null))
      errors.push({ field: 'split', code: 'PercentDecimals', message: 'Percentages take up to two decimals' });
    split = {
      $type: 'at.afterm.expense#percent',
      shares: shares.map((s) => ({ member: s.member, basisPoints: s.basisPoints ?? 0 }))
    };
  } else {
    const shares = people.map((member) => {
      try {
        return { member, amount: isCurrency(currency) ? parseAmount(form.absolutes[member] || '0', currency) : 0 };
      } catch {
        errors.push({ field: 'split', code: 'InvalidShare', message: 'Invalid share for a participant' });
        return { member, amount: 0 };
      }
    });
    split = { $type: 'at.afterm.expense#absolute', shares };
  }

  const draft: ExpenseDraft & { paidBy: string } = {
    title: form.title.trim(),
    amount,
    currency,
    paidBy: form.paidBy,
    split
  };
  if (form.description.trim()) draft.description = form.description.trim();
  if (errors.length === 0) errors.push(...validateExpense(draft, members));
  const ok = errors.length === 0;
  return { draft: ok ? draft : null, errors, preview: ok ? allocate(draft.amount, draft.split) : [] };
}

export function expenseToForm(e: Expense, members: string[]): ExpenseForm {
  const form = emptyExpenseForm(e.paidBy, members, e.currency);
  form.title = e.title;
  form.description = e.description ?? '';
  form.amount = minorToInput(e.amount, e.currency);
  if (e.split.$type === 'at.afterm.expense#equal') {
    form.splitType = 'equal';
    form.participants = [...e.split.participants];
  } else if (e.split.$type === 'at.afterm.expense#percent') {
    form.splitType = 'percent';
    form.participants = e.split.shares.map((s) => s.member);
    for (const s of e.split.shares) form.percents[s.member] = basisPointsToPercent(s.basisPoints);
  } else {
    form.splitType = 'absolute';
    form.participants = e.split.shares.map((s) => s.member);
    for (const s of e.split.shares) form.absolutes[s.member] = minorToInput(s.amount, e.currency);
  }
  return form;
}

export type PaymentForm = { from: string; to: string; amount: string; currency: string; note: string };

export function paymentFromForm(form: PaymentForm, members: string[]): FormResult<PaymentDraft & { from: string }> {
  const errors: FieldError[] = [];
  const currency = form.currency.trim().toUpperCase();
  let amount = NaN;
  if (!isCurrency(currency)) errors.push({ field: 'currency', code: 'UnknownCurrency', message: 'Unknown ISO 4217 currency code' });
  else {
    try {
      amount = parseAmount(form.amount, currency);
    } catch (e) {
      errors.push(amountError(e));
    }
  }
  const draft: PaymentDraft & { from: string } = { from: form.from, to: form.to, amount, currency };
  if (form.note.trim()) draft.note = form.note.trim();
  if (errors.length === 0) errors.push(...validatePayment(draft, members));
  return { draft: errors.length ? null : draft, errors };
}

export function paymentToForm(p: Payment): PaymentForm {
  return { from: p.from, to: p.to, amount: minorToInput(p.amount, p.currency), currency: p.currency, note: p.note ?? '' };
}

export const decimalsHint = (currency: string) =>
  isCurrency(currency) ? `${currencyDecimals(currency)} decimals` : '';
