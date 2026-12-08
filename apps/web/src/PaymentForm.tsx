import { CURRENCIES } from '@aftermath/shared/money';
import { type FormEvent, useState } from 'react';
import { Button } from './bits.tsx';
import { type PaymentForm as Form, paymentFromForm } from './form.ts';
import { shortName } from './look.ts';
import { nameOf } from './names.ts';
import { errorText, useT } from './i18n/index.tsx';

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

export function PaymentForm({ title, submitLabel, me, members, people, initial, defaultCurrency, onSubmit, onCancel }: Props) {
  const t = useT();
  const blank = (): Form => ({
    from: me,
    to: members.find((m) => m !== me) ?? '',
    amount: '',
    currency: defaultCurrency ?? 'EUR',
    note: ''
  });
  const [form, setForm] = useState<Form>(initial ?? blank());
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<unknown>(null);
  const choices = [...members, ...[form.from, form.to].filter((d) => d && !members.includes(d))];
  const result = paymentFromForm(form, choices);
  const set = (patch: Partial<Form>) => {
    setTouched(true);
    setForm((f) => ({ ...f, ...patch }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!result.draft) return;
    setBusy(true);
    setServerError(null);
    try {
      await onSubmit(result.draft);
      if (!initial) setForm({ ...blank(), currency: form.currency });
      setTouched(false);
    } catch (err) {
      setServerError(err);
    } finally {
      setBusy(false);
    }
  }

  const who = (value: string, onChange: (v: string) => void, label: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {choices.map((d) => (
          <option key={d} value={d}>
            {shortName(d, people, me, t.common.you)}
            {d === me ? '' : ` (${nameOf(d, people)})`}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <form aria-label={title} onSubmit={submit} className="card panel panel-gap">
      <h2 className="display sm">{title}</h2>
      <div className="field-row">
        {who(form.from, (from) => set({ from }), t.paymentForm.from)}
        {who(form.to, (to) => set({ to }), t.paymentForm.to)}
      </div>
      <div className="field-row">
        <label className="field">
          <span className="field-label">{t.common.amount}</span>
          <input className="input" inputMode="decimal" placeholder="0.00" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
        </label>
        <label className="field">
          <span className="field-label">{t.common.currency}</span>
          <select className="input" value={form.currency} onChange={(e) => set({ currency: e.target.value })}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span className="field-label">{t.paymentForm.note}</span>
        <input className="input" value={form.note} onChange={(e) => set({ note: e.target.value })} />
      </label>
      {touched && result.errors.length > 0 && (
        <ul className="error errors">
          {result.errors.map((e) => (
            <li key={e.field + e.code}>{errorText(t, e)}</li>
          ))}
        </ul>
      )}
      {serverError !== null && <p className="error">{errorText(t, serverError)}</p>}
      <div className="actions">
        {onCancel && (
          <button type="button" className="btn btn-soft btn-lg" onClick={onCancel}>
            {t.common.cancel}
          </button>
        )}
        <Button className="btn btn-dark btn-lg" disabled={!result.draft} busy={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
