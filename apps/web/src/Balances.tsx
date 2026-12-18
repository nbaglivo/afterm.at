import type { Balances as Book } from '@afterm.at/shared/balances';
import type { Transfer } from '@afterm.at/shared/settle';
import { money, shortName } from './look.ts';
import { useT } from './i18n/index.tsx';

type Props = { balances: Book; transfers: Transfer[]; people: Record<string, string | null>; me: string };

/** My side of the group per currency, then what the others still owe each other. */
export function Balances({ balances, transfers, people, me }: Props) {
  const t = useT();
  const name = (did: string) => shortName(did, people, me, t.common.you);
  const mine = Object.keys(balances)
    .sort()
    .map((currency) => ({ currency, net: balances[currency]![me] ?? 0 }))
    .filter((b) => b.net !== 0);
  const others = transfers.filter((tr) => tr.from !== me && tr.to !== me);

  return (
    <aside aria-label={t.balances.aria} className="stack-sm">
      {mine.length === 0 && (
        <section className="balance-card" style={{ background: '#ECE6FF' }}>
          <span className="tile-label">{t.balances.yours}</span>
          <span className="display lg">{t.balances.allSquare}</span>
        </section>
      )}
      {mine.map(({ currency, net }) => {
        const owed = net > 0;
        const lines = transfers.filter((tr) => tr.currency === currency && (owed ? tr.to === me : tr.from === me));
        return (
          <section key={currency} className={`balance-card ${owed ? 'pos' : 'neg'}`}>
            <span className="tile-label">{owed ? t.balances.owedHere : t.balances.oweHere}</span>
            <span className="display lg balance-amount">{money(Math.abs(net), currency)}</span>
            <div className="balance-lines">
              {lines.map((tr) => (
                <div key={`${tr.from}-${tr.to}`} className="balance-line">
                  <span>{owed ? t.balances.owesYou(name(tr.from)) : t.balances.youOwe(name(tr.to))}</span>
                  <span className="mono">{money(tr.amount, currency)}</span>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      {others.length > 0 && (
        <section className="card balance-others">
          <span className="tile-label">{t.balances.betweenOthers}</span>
          {others.map((tr) => (
            <div key={`${tr.currency}-${tr.from}-${tr.to}`} className="balance-line">
              <span>{t.balances.pays(name(tr.from), name(tr.to))}</span>
              <span className="mono">{money(tr.amount, tr.currency)}</span>
            </div>
          ))}
        </section>
      )}
    </aside>
  );
}
