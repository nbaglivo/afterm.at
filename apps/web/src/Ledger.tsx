import type { HistoryStep, LedgerItem } from '@aftermath/shared/ledger';
import { formatAmount } from '@aftermath/shared/money';
import type { Expense, Payment } from '@aftermath/shared/split';
import { useState } from 'react';
import { ExpenseForm } from './ExpenseForm.tsx';
import { PaymentForm } from './PaymentForm.tsx';
import { expenseToForm, paymentToForm } from './form.ts';
import { nameOf } from './names.ts';

type People = Record<string, string | null>;

function summary(record: Expense | Payment | null, people: People) {
  if (!record) return '';
  if (record.$type === 'at.afterm.expense')
    return `${record.title}: ${formatAmount(record.amount, record.currency)}, paid by ${nameOf(record.paidBy, people)}`;
  return `${nameOf(record.from, people)} paid ${nameOf(record.to, people)} ${formatAmount(record.amount, record.currency)}`;
}

const verb = { create: 'Created', update: 'Edited', delete: 'Deleted' } as const;
const when = (iso: string) => new Date(iso).toLocaleString();

function History({ steps, people }: { steps: HistoryStep[]; people: People }) {
  return (
    <section aria-label="History">
      <ol>
        {steps.map((s) => (
          <li key={s.uri}>
            {verb[s.action]} by {nameOf(s.createdBy, people)} <span className="muted">{when(s.createdAt)}</span>
            {s.record && <div className="muted">{summary(s.record, people)}</div>}
          </li>
        ))}
      </ol>
    </section>
  );
}

type Props = {
  items: LedgerItem[];
  me: string;
  members: string[];
  people: People;
  onEdit: (uri: string, draft: object) => Promise<void>;
  onDelete: (uri: string) => Promise<void>;
};

export function Ledger({ items, me, members, people, onEdit, onDelete }: Props) {
  const [open, setOpen] = useState<{ uri: string; mode: 'edit' | 'history' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toggle = (uri: string, mode: 'edit' | 'history') =>
    setOpen((o) => (o?.uri === uri && o.mode === mode ? null : { uri, mode }));

  if (items.length === 0) return <p className="muted">Nothing here yet.</p>;
  return (
    <>
      {error && <p className="error">{error}</p>}
      <ul className="list">
        {items.map((item) => {
          const shown = item.current ?? [...item.history].reverse().find((h) => h.record)?.record ?? null;
          const isOpen = open?.uri === item.uri;
          return (
            <li key={item.uri} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className={item.deleted ? 'deleted' : ''}>
                  {shown?.$type === 'at.afterm.expense' ? (
                    <>
                      <strong>{shown.title}</strong>{' '}
                      <span className="muted">paid by {nameOf(shown.paidBy, people)}</span>
                    </>
                  ) : shown ? (
                    <span>
                      {nameOf(shown.from, people)} paid {nameOf(shown.to, people)}
                      {shown.note && <span className="muted"> — {shown.note}</span>}
                    </span>
                  ) : null}
                  {shown && <span className="amount"> {formatAmount(shown.amount, shown.currency)}</span>}
                  {item.history.length > 1 && <span className="muted"> · edited</span>}
                </div>
                <div className="row">
                  {!item.deleted && (
                    <>
                      <button className="link" onClick={() => toggle(item.uri, 'edit')}>
                        Edit
                      </button>
                      <button
                        className="link"
                        onClick={() => {
                          if (!confirm('Delete this? It stays in the history.')) return;
                          onDelete(item.uri).catch((e) => setError(e.message));
                        }}
                      >
                        Delete
                      </button>
                    </>
                  )}
                  <button className="link" onClick={() => toggle(item.uri, 'history')}>
                    History
                  </button>
                </div>
              </div>
              {isOpen && open.mode === 'history' && <History steps={item.history} people={people} />}
              {isOpen && open.mode === 'edit' && item.current?.$type === 'at.afterm.expense' && (
                <ExpenseForm
                  title="Edit expense"
                  submitLabel="Save"
                  me={me}
                  members={members}
                  people={people}
                  initial={expenseToForm(item.current, members)}
                  onSubmit={async (draft) => {
                    await onEdit(item.uri, draft);
                    setOpen(null);
                  }}
                  onCancel={() => setOpen(null)}
                />
              )}
              {isOpen && open.mode === 'edit' && item.current?.$type === 'at.afterm.payment' && (
                <PaymentForm
                  title="Edit payment"
                  submitLabel="Save"
                  me={me}
                  members={members}
                  people={people}
                  initial={paymentToForm(item.current)}
                  onSubmit={async (draft) => {
                    await onEdit(item.uri, draft);
                    setOpen(null);
                  }}
                  onCancel={() => setOpen(null)}
                />
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
