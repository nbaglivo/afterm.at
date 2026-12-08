import { useState } from 'react';
import { api } from './api.ts';
import { Avatar, Button, Info, Link, PageHead } from './bits.tsx';
import { money, shortName } from './look.ts';
import { groupName } from './names.ts';
import { PaymentForm } from './PaymentForm.tsx';
import { navigate, paths } from './router.ts';
import { GroupGate, useGroup } from './useGroup.tsx';

const Dashes = () => (
  <svg width="48" height="16" viewBox="0 0 48 16" fill="none" stroke="#17695B" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M2 8h40" strokeDasharray="3 5" />
    <path d="m38 3 6 5-6 5" />
  </svg>
);

export function SettleUp({ group, me }: { group: string; me: string }) {
  const state = useGroup(group);
  const [picked, setPicked] = useState(0);
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
              <PageHead crumbs={<><Link to={paths.group(group)}>{gname}</Link> / Settle up</>} title="Settle up" />
              {sel ? (
                <div className="split-panels">
                  <section className={`panel settle-visual ${sel.to === me ? 'owed' : 'owing'}`} aria-live="polite">
                    <div className="settle-people">
                      <Avatar did={sel.from} people={view.people} index={color(sel.from)} size={68} ring="#FFFFFF" />
                      <Dashes />
                      <Avatar did={sel.to} people={view.people} index={color(sel.to)} size={68} ring="#FFFFFF" />
                    </div>
                    <p className="settle-who">{sel.to === me ? `${name(sel.from)} pays you` : `You pay ${name(sel.to)}`}</p>
                    <p className={`display huge ${sel.to === me ? 'pos' : 'neg'}`}>{money(sel.amount, sel.currency)}</p>
                    <p className="small-note">
                      {sel.to === me
                        ? `Clears everything ${name(sel.from)} owes you in ${gname}`
                        : `Clears everything you owe ${name(sel.to)} in ${gname}`}
                    </p>
                  </section>
                  <section className="card panel panel-gap">
                    <div role="group" aria-labelledby="settling" className="stack-xs">
                      <h2 id="settling" className="field-label">
                        Who's settling?
                      </h2>
                      {moves.map((t, i) => {
                        const them = t.to === me ? t.from : t.to;
                        return (
                          <button
                            key={`${t.currency}-${t.from}-${t.to}`}
                            className="settle-option"
                            aria-pressed={t === sel}
                            onClick={() => setPicked(i)}
                          >
                            <Avatar did={them} people={view.people} index={color(them)} size={34} />
                            <span className="person-name">{name(them)}</span>
                            <span className={`mono ${t.to === me ? 'pos' : 'neg'}`}>
                              {t.to === me ? 'owes' : 'you owe'} {money(t.amount, t.currency)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="small-note info">
                      <Info />
                      Afterm.at only keeps the tally. No money moves through the app.
                    </p>
                    {error && <p className="error">{error}</p>}
                    <div className="actions">
                      <Link to={paths.group(group)} className="btn btn-soft btn-lg">
                        Cancel
                      </Link>
                      <Button
                        className="btn btn-dark btn-lg"
                        busy={busy}
                        onClick={() => {
                          setBusy(true);
                          setError(null);
                          record({ from: sel.from, to: sel.to, amount: sel.amount, currency: sel.currency }).catch((e) => {
                            setError(e.message);
                            setBusy(false);
                          });
                        }}
                      >
                        Record {money(sel.amount, sel.currency)} payment
                      </Button>
                    </div>
                  </section>
                </div>
              ) : (
                <p className="card notice">You're all square in {gname}: nobody owes you, and you owe nobody.</p>
              )}
              {sel && !other ? (
                <button className="link" onClick={() => setOther(true)}>
                  Record a different payment
                </button>
              ) : (
                <PaymentForm
                  title="Record a payment"
                  submitLabel="Record payment"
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
