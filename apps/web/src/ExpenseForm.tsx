import { CURRENCIES } from '@aftermath/shared/money';
import { type FormEvent, useMemo, useState } from 'react';
import { Arrow, Avatar, Button } from './bits.tsx';
import { type ExpenseForm as Form, type SplitType, emptyExpenseForm, expenseFromForm } from './form.ts';
import { currencySymbol, money, shortName } from './look.ts';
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

const MODES: { type: SplitType; label: string; heading: string }[] = [
  { type: 'equal', label: 'Equally', heading: 'Split equally between' },
  { type: 'percent', label: 'By %', heading: 'Split by percentage' },
  { type: 'absolute', label: 'By amount', heading: 'Split by amount' }
];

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
    set({ participants: on ? choices.filter((d) => d === did || form.participants.includes(d)) : form.participants.filter((p) => p !== did) });
  const mode = MODES.find((m) => m.type === form.splitType)!;
  const errors = [...new Set(result.errors.map((e) => e.message))];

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
    <form aria-label={title} onSubmit={submit} className="split-panels">
      <section className="card card-pink panel">
        <label htmlFor="amount" className="field-label">
          Amount
        </label>
        <div className="amount-box">
          <span className="amount-symbol" aria-hidden="true">
            {currencySymbol(form.currency)}
          </span>
          <input
            id="amount"
            className="amount-input"
            inputMode="decimal"
            placeholder="0.00"
            value={form.amount}
            onChange={(e) => set({ amount: e.target.value })}
          />
          <select
            aria-label="Currency"
            className="currency"
            value={form.currency}
            onChange={(e) => set({ currency: e.target.value })}
          >
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <label htmlFor="title" className="field-label spaced">
          Description
        </label>
        <input
          id="title"
          className="input"
          value={form.title}
          maxLength={300}
          placeholder="Dinner, rent, tickets…"
          onChange={(e) => set({ title: e.target.value })}
        />
        <label htmlFor="notes" className="field-label spaced">
          Notes (optional)
        </label>
        <textarea
          id="notes"
          className="input textarea"
          rows={3}
          value={form.description}
          onChange={(e) => set({ description: e.target.value })}
        />
      </section>

      <section className="card panel panel-gap">
        <div role="group" aria-labelledby="paid-by" className="stack-xs">
          <h2 id="paid-by" className="field-label">
            Paid by
          </h2>
          <div className="pill-grid">
            {choices.map((d) => (
              <button
                key={d}
                type="button"
                className="pill"
                aria-pressed={form.paidBy === d}
                title={nameOf(d, people)}
                onClick={() => set({ paidBy: d })}
              >
                {shortName(d, people, me)}
              </button>
            ))}
          </div>
        </div>

        <div className="stack-xs">
          <div className="split-head">
            <h2 className="field-label">{mode.heading}</h2>
            <span className="mono small-note">
              {form.participants.length} of {choices.length}
            </span>
          </div>
          <div role="group" aria-label="Split" className="segmented">
            {MODES.map((m) => (
              <button
                key={m.type}
                type="button"
                aria-pressed={form.splitType === m.type}
                onClick={() => set({ splitType: m.type })}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div>
            {choices.map((d, i) => {
              const on = form.participants.includes(d);
              const share = result.preview.find((p) => p.member === d);
              const name = shortName(d, people, me);
              return (
                <div className="person-row" key={d}>
                  <label className="person-check">
                    <input type="checkbox" checked={on} onChange={(e) => toggle(d, e.target.checked)} />
                    <Avatar did={d} people={people} index={i} />
                    <span className="person-name" title={nameOf(d, people)}>
                      {name}
                    </span>
                  </label>
                  {on && form.splitType === 'percent' && (
                    <input
                      aria-label={`% ${nameOf(d, people)}`}
                      className="input share-input"
                      inputMode="decimal"
                      placeholder="%"
                      value={form.percents[d] ?? ''}
                      onChange={(e) => set({ percents: { ...form.percents, [d]: e.target.value } })}
                    />
                  )}
                  {on && form.splitType === 'absolute' && (
                    <input
                      aria-label={`Share ${nameOf(d, people)}`}
                      className="input share-input"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={form.absolutes[d] ?? ''}
                      onChange={(e) => set({ absolutes: { ...form.absolutes, [d]: e.target.value } })}
                    />
                  )}
                  <span className={`mono share ${share ? '' : 'faint'}`}>{share ? money(share.amount, form.currency) : '—'}</span>
                </div>
              );
            })}
          </div>
        </div>

        {touched && errors.length > 0 && (
          <ul className="error errors">
            {errors.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}
        {serverError && <p className="error">{serverError}</p>}
        <div className="actions">
          {onCancel && (
            <button type="button" className="btn btn-soft btn-lg" onClick={onCancel}>
              Cancel
            </button>
          )}
          <Button className="btn btn-dark btn-lg" disabled={!result.draft} busy={busy}>
            {submitLabel}
            <Arrow />
          </Button>
        </div>
      </section>
    </form>
  );
}
