import type { HistoryStep } from '@aftermath/shared/ledger';
import type { Expense, Payment } from '@aftermath/shared/split';
import { useState } from 'react';
import { api } from './api.ts';
import { Button, Link, PageHead } from './bits.tsx';
import { DeleteDialog } from './DeleteDialog.tsx';
import { ConfirmButton, ConsentNotice, StatusBadge, Waiting, isConsent, useConfirm } from './Confirm.tsx';
import { ExpenseForm } from './ExpenseForm.tsx';
import { expenseToForm, paymentToForm } from './form.ts';
import { shownRecord } from './Ledger.tsx';
import { money } from './look.ts';
import { groupName, nameOf } from './names.ts';
import { PaymentForm } from './PaymentForm.tsx';
import { navigate, paths } from './router.ts';
import { GroupGate, useGroup } from './useGroup.tsx';
import { type Dict, errorText, useI18n } from './i18n/index.tsx';

type People = Record<string, string | null>;

function summary(t: Dict, record: Expense | Payment | null, people: People) {
  if (!record) return '';
  if (record.$type === 'at.afterm.expense')
    return t.item.expenseSummary(record.title, money(record.amount, record.currency), nameOf(record.paidBy, people));
  return t.item.paymentSummary(nameOf(record.from, people), nameOf(record.to, people), money(record.amount, record.currency));
}

const when = (iso: string, locale: string) =>
  new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

function History({ steps, people }: { steps: HistoryStep[]; people: People }) {
  const { t, locale } = useI18n();
  return (
    <section aria-label={t.item.history} className="card panel stack-xs">
      <h2 className="display sm">{t.item.history}</h2>
      <ol className="history">
        {[...steps].reverse().map((s) => (
          <li key={s.uri}>
            <span>{t.item.step[s.action](nameOf(s.createdBy, people))}</span>
            <span className="mono small-note">{when(s.createdAt, locale)}</span>
            {s.record && <span className="muted">{summary(t, s.record, people)}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function ItemPage({ group, uri, me }: { group: string; uri: string; me: string }) {
  const { t } = useI18n();
  const state = useGroup(group);
  const [error, setError] = useState<unknown>(null);
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const confirmer = useConfirm(group, state.reload);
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
          if (!item) return <PageHead crumbs={crumbs(t.item.notFound)} title={t.item.notInLedger} />;
          const r = shownRecord(item);
          const c = view.confirmations[uri];
          const conf = c && (c.mine || c.waiting.length > 0) ? c : null;
          const members = view.members.map((m) => m.did);
          const title = r?.$type === 'at.afterm.expense' ? r.title : t.item.payment;
          const edit = async (draft: object) => {
            await api.edit(group, uri, draft);
            back();
          };
          return (
            <>
              <PageHead crumbs={crumbs(item.deleted ? t.item.deletedCrumb : t.item.editCrumb)} title={title} />
              {item.deleted && <p className="card notice">{t.item.deletedNotice}</p>}
              {conf && (
                <section className="card panel stack-xs" aria-label={t.ledger.confirm}>
                  {conf.mine && (
                    <div className="actions">
                      <StatusBadge mine={conf.mine} />
                      <ConfirmButton mine={conf.mine} busy={confirmer.busy === uri} onClick={() => confirmer.confirm(uri, item.versionCid)} />
                    </div>
                  )}
                  <Waiting dids={conf.waiting} people={view.people} me={me} />
                  {isConsent(confirmer.error) && <ConsentNotice />}
                  {confirmer.error !== null && !isConsent(confirmer.error) && <p className="error">{errorText(t, confirmer.error)}</p>}
                </section>
              )}
              {!item.deleted && item.current?.$type === 'at.afterm.expense' && (
                <ExpenseForm
                  title={t.item.editExpense}
                  submitLabel={t.common.save}
                  me={me}
                  members={members}
                  people={view.people}
                  avatars={view.avatars}
                  initial={expenseToForm(item.current, members)}
                  onSubmit={edit}
                  onCancel={back}
                />
              )}
              {!item.deleted && item.current?.$type === 'at.afterm.payment' && (
                <PaymentForm
                  title={t.item.editPayment}
                  submitLabel={t.common.save}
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
                  <Button className="btn btn-danger" onClick={() => setAsking(true)}>
                    {t.item.delete}
                  </Button>
                </div>
              )}
              {asking && !item.deleted && (
                <DeleteDialog
                  payment={r?.$type === 'at.afterm.payment'}
                  subtitle={
                    r?.$type === 'at.afterm.expense'
                      ? `${r.title} · ${money(r.amount, r.currency)}`
                      : summary(t, r, view.people)
                  }
                  steps={item.history}
                  people={view.people}
                  busy={deleting}
                  onCancel={() => setAsking(false)}
                  onConfirm={() => {
                    setError(null);
                    setDeleting(true);
                    api.remove(group, uri).then(back, (e) => {
                      setError(e);
                      setDeleting(false);
                      setAsking(false);
                    });
                  }}
                />
              )}
              {error !== null && <p className="error">{errorText(t, error)}</p>}
            </>
          );
        }}
      </GroupGate>
    </div>
  );
}
