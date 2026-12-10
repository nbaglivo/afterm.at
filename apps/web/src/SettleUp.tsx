import { useState } from 'react';
import { api } from './api.ts';
import { Avatar, Button, Info, Link, PageHead } from './bits.tsx';
import { money, shortName } from './look.ts';
import { groupName } from './names.ts';
import { PaymentForm } from './PaymentForm.tsx';
import { navigate, paths } from './router.ts';
import { GroupGate, useGroup } from './useGroup.tsx';
import { errorText, useT } from './i18n/index.tsx';

const Dashes = () => (
  <svg width="48" height="16" viewBox="0 0 48 16" fill="none" stroke="#17695B" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M2 8h40" strokeDasharray="3 5" />
    <path d="m38 3 6 5-6 5" />
  </svg>
);

export function SettleUp({ group, me }: { group: string; me: string }) {
  const t = useT();
  const state = useGroup(group);
  const [picked, setPicked] = useState(0);
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const back = () => navigate(paths.group(group));

  return (
    <div className="narrow stack">
      <GroupGate group={group} state={state}>
        {(view) => {
          const members = view.members.map((m) => m.did);
          const color = (d: string) => members.indexOf(d);
          const name = (d: string) => shortName(d, view.people, me);
          const gname = groupName(view.group);
          // Mine first: what others owe me, then what I owe.
          const moves = view.transfers
            .filter((t) => t.to === me || t.from === me)
            .sort((x, y) => Number(y.to === me) - Number(x.to === me) || y.amount - x.amount);
          const sel = moves[Math.min(picked, moves.length - 1)];
          const record = async (draft: object) => {
            await api.addPayment(group, draft);
            back();
          };
          const lastCurrency = view.items.find((i) => i.current)?.current?.currency ?? 'EUR';

          return (
            <>
              <PageHead crumbs={<><Link to={paths.group(group)}>{gname}</Link> / {t.common.settleUp}</>} title={t.common.settleUp} />
              {sel ? (
                <div className="split-panels">
                  <section className={`panel settle-visual ${sel.to === me ? 'owed' : 'owing'}`} aria-live="polite">
                    <div className="settle-people">
                      <Avatar did={sel.from} people={view.people} index={color(sel.from)} size={68} ring="#FFFFFF" src={view.avatars?.[sel.from]} />
                      <Dashes />
                      <Avatar did={sel.to} people={view.people} index={color(sel.to)} size={68} ring="#FFFFFF" src={view.avatars?.[sel.to]} />
                    </div>
                    <p className="settle-who">{sel.to === me ? t.settle.paysYou(name(sel.from)) : t.settle.youPay(name(sel.to))}</p>
                    <p className={`display huge ${sel.to === me ? 'pos' : 'neg'}`}>{money(sel.amount, sel.currency)}</p>
                    <p className="small-note">
                      {sel.to === me ? t.settle.clearsOwedYou(name(sel.from), gname) : t.settle.clearsYouOwe(name(sel.to), gname)}
                    </p>
                  </section>
                  <section className="card panel panel-gap">
                    <div role="group" aria-labelledby="settling" className="stack-xs">
                      <h2 id="settling" className="field-label">
                        {t.settle.whoSettling}
                      </h2>
                      {moves.map((tr, i) => {
                        const them = tr.to === me ? tr.from : tr.to;
                        return (
                          <button
                            key={`${tr.currency}-${tr.from}-${tr.to}`}
                            className="settle-option"
                            aria-pressed={tr === sel}
                            onClick={() => setPicked(i)}
                          >
                            <Avatar did={them} people={view.people} index={color(them)} size={34} src={view.avatars?.[them]} />
                            <span className="person-name">{name(them)}</span>
                            <span className={`mono ${tr.to === me ? 'pos' : 'neg'}`}>
                              {tr.to === me ? t.settle.owes : t.settle.youOwe} {money(tr.amount, tr.currency)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="small-note info">
                      <Info />
                      {t.settle.tallyOnly}
                    </p>
                    {error !== null && <p className="error">{errorText(t, error)}</p>}
                    <div className="actions">
                      <Link to={paths.group(group)} className="btn btn-soft btn-lg">
                        {t.common.cancel}
                      </Link>
                      <Button
                        className="btn btn-dark btn-lg"
                        busy={busy}
                        onClick={() => {
                          setBusy(true);
                          setError(null);
                          record({ from: sel.from, to: sel.to, amount: sel.amount, currency: sel.currency }).catch((e) => {
                            setError(e);
                            setBusy(false);
                          });
                        }}
                      >
                        {t.settle.record(money(sel.amount, sel.currency))}
                      </Button>
                    </div>
                  </section>
                </div>
              ) : (
                <p className="card notice">{t.settle.allSquare(gname)}</p>
              )}
              {sel && !other ? (
                <button className="link" onClick={() => setOther(true)}>
                  {t.settle.different}
                </button>
              ) : (
                <PaymentForm
                  title={t.settle.formTitle}
                  submitLabel={t.settle.formSubmit}
                  me={me}
                  members={members}
                  people={view.people}
                  defaultCurrency={lastCurrency}
                  onSubmit={record}
                />
              )}
            </>
          );
        }}
      </GroupGate>
    </div>
  );
}
