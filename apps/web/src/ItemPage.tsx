import type { HistoryStep } from '@aftermath/shared/ledger';
import type { Expense, Payment } from '@aftermath/shared/split';
import { useState } from 'react';
import { api } from './api.ts';
import { Button, Link, PageHead } from './bits.tsx';
import { ExpenseForm } from './ExpenseForm.tsx';
import { expenseToForm, paymentToForm } from './form.ts';
import { shownRecord } from './Ledger.tsx';
import { money } from './look.ts';
import { groupName, nameOf } from './names.ts';
import { PaymentForm } from './PaymentForm.tsx';
import { navigate, paths } from './router.ts';
import { GroupGate, useGroup } from './useGroup.tsx';
import { useLocale } from './i18n/index.tsx';

type People = Record<string, string | null>;

function summary(record: Expense | Payment | null, people: People) {
  if (!record) return '';
  if (record.$type === 'at.afterm.expense')
    return `${record.title}: ${money(record.amount, record.currency)}, paid by ${nameOf(record.paidBy, people)}`;
  return `${nameOf(record.from, people)} paid ${nameOf(record.to, people)} ${money(record.amount, record.currency)}`;
}

const verb = { create: 'Created', update: 'Edited', delete: 'Deleted' } as const;
const when = (iso: string, locale: string) =>
  new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

function History({ steps, people }: { steps: HistoryStep[]; people: People }) {
  const locale = useLocale();
  return (
    <section aria-label="History" className="card panel stack-xs">
      <h2 className="display sm">History</h2>
      <ol className="history">
        {[...steps].reverse().map((s) => (
          <li key={s.uri}>
            <span>
              {verb[s.action]} by {nameOf(s.createdBy, people)}
            </span>
            <span className="mono small-note">{when(s.createdAt, locale)}</span>
            {s.record && <span className="muted">{summary(s.record, people)}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function ItemPage({ group, uri, me }: { group: string; uri: string; me: string }) {
  const state = useGroup(group);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const back = () => navigate(paths.group(group));

  return (
    <div className="narrow stack">
      <GroupGate group={group} state={state}>
        {(view) => {
          const item = view.items.find((i) => i.uri === uri);
          const crumbs = (label: string) => (
            <>
              <Link to={paths.group(group)}>{groupName(view.group)}</Link> / {label}
            </>
          );
          if (!item) return <PageHead crumbs={crumbs('Not found')} title="This item is not in the ledger" />;
          const r = shownRecord(item);
          const members = view.members.map((m) => m.did);
          const title = r?.$type === 'at.afterm.expense' ? r.title : 'Payment';
          const edit = async (draft: object) => {
            await api.edit(group, uri, draft);
            back();
          };
          return (
            <>
              <PageHead crumbs={crumbs(item.deleted ? 'Deleted' : 'Edit')} title={title} />
              {item.deleted && <p className="card notice">This was deleted. It stays in the history.</p>}
              {!item.deleted && item.current?.$type === 'at.afterm.expense' && (
                <ExpenseForm
                  title="Edit expense"
                  submitLabel="Save"
                  me={me}
                  members={members}
                  people={view.people}
                  initial={expenseToForm(item.current, members)}
                  onSubmit={edit}
                  onCancel={back}
                />
              )}
              {!item.deleted && item.current?.$type === 'at.afterm.payment' && (
                <PaymentForm
                  title="Edit payment"
                  submitLabel="Save"
                  me={me}
                  members={members}
                  people={view.people}
                  initial={paymentToForm(item.current)}
                  onSubmit={edit}
                  onCancel={back}
                />
              )}
              <History steps={item.history} people={view.people} />
              {!item.deleted && (
                <div className="actions">
                  <Button
                    className="btn btn-danger"
                    busy={deleting}
                    onClick={() => {
                      if (!confirm('Delete this? It stays in the history.')) return;
                      setDeleting(true);
                      api.remove(group, uri).then(back, (e) => {
                        setError(e.message);
                        setDeleting(false);
                      });
                    }}
                  >
                    Delete
                  </Button>
                </div>
              )}
              {error && <p className="error">{error}</p>}
            </>
          );
        }}
      </GroupGate>
    </div>
  );
}
