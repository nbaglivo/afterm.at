import { CURRENCIES, formatAmount } from '@aftermath/shared/money';
import { type FormEvent, useMemo, useState } from 'react';
import { type ExpenseForm as Form, type SplitType, emptyExpenseForm, expenseFromForm } from './form.ts';
import { nameOf } from './names.ts';

type Props = {
  title: string;
  submitLabel: string;
  me: string;
  members: string[];
  people: Record<string, string | null>;
  initial?: Form;
  defaultCurrency?: string;
  onSubmit: (draft: object) => Promise<void>;
  onCancel?: () => void;
};

export function ExpenseForm({ title, submitLabel, me, members, people, initial, defaultCurrency, onSubmit, onCancel }: Props) {
  const [form, setForm] = useState<Form>(initial ?? emptyExpenseForm(me, members, defaultCurrency));
  const [touched, setTouched] = useState(Boolean(initial));
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  // Members plus anyone already on the item (someone who left the group).
  const choices = useMemo(
    () => [...members, ...[form.paidBy, ...form.participants].filter((d) => !members.includes(d))].filter(
      (d, i, all) => all.indexOf(d) === i
    ),
    [members, form.paidBy, form.participants]
  );
  const result = expenseFromForm(form, choices);
  const set = (patch: Partial<Form>) => {
    setTouched(true);
    setForm((f) => ({ ...f, ...patch }));
  };
  const toggle = (did: string, on: boolean) =>
    set({ participants: on ? [...form.participants, did] : form.participants.filter((p) => p !== did) });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!result.draft) return;
    setBusy(true);
    setServerError(null);
    try {
      await onSubmit(result.draft);
      if (!initial) setForm(emptyExpenseForm(me, members, form.currency));
      setTouched(false);
    } catch (err) {
      setServerError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form aria-label={title} onSubmit={submit}>
      <h3>{title}</h3>
      <div className="row">
        <label>
          Title
          <input value={form.title} maxLength={300} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label>
          Amount
          <input inputMode="decimal" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
        </label>
        <label>
          Currency
          <select value={form.currency} onChange={(e) => set({ currency: e.target.value })}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Description (optional)
        <textarea rows={2} value={form.description} onChange={(e) => set({ description: e.target.value })} />
      </label>
      <div className="row">
        <label>
          Paid by
          <select value={form.paidBy} onChange={(e) => set({ paidBy: e.target.value })}>
            {choices.map((d) => (
              <option key={d} value={d}>
                {nameOf(d, people)}
                {d === me ? ' (you)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          Split
          <select value={form.splitType} onChange={(e) => set({ splitType: e.target.value as SplitType })}>
            <option value="equal">Equally</option>
            <option value="percent">By percentage</option>
            <option value="absolute">By amount</option>
          </select>
        </label>
      </div>
      <fieldset>
        <legend>Shared by</legend>
        {choices.map((d) => {
          const on = form.participants.includes(d);
          const share = result.preview.find((p) => p.member === d);
          return (
            <div className="row" key={d}>
              <label style={{ flexDirection: 'row', alignItems: 'center' }}>
                <input type="checkbox" checked={on} onChange={(e) => toggle(d, e.target.checked)} />
                {nameOf(d, people)}
              </label>
              {on && form.splitType === 'percent' && (
                <input
                  aria-label={`% ${nameOf(d, people)}`}
                  inputMode="decimal"
                  placeholder="%"
                  value={form.percents[d] ?? ''}
                  onChange={(e) => set({ percents: { ...form.percents, [d]: e.target.value } })}
                />
              )}
              {on && form.splitType === 'absolute' && (
                <input
                  aria-label={`Share ${nameOf(d, people)}`}
                  inputMode="decimal"
                  value={form.absolutes[d] ?? ''}
                  onChange={(e) => set({ absolutes: { ...form.absolutes, [d]: e.target.value } })}
                />
              )}
              {share && <span className="amount">{formatAmount(share.amount, form.currency)}</span>}
            </div>
          );
        })}
      </fieldset>
      {touched && result.errors.length > 0 && (
        <ul className="error">
          {[...new Set(result.errors.map((e) => e.message))].map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
      {serverError && <p className="error">{serverError}</p>}
      <div className="row">
        <button disabled={!result.draft || busy}>{submitLabel}</button>
        {onCancel && (
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
