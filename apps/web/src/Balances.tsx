import type { Balances as Book } from '@aftermath/shared/balances';
import type { Transfer } from '@aftermath/shared/settle';
import { money, shortName } from './look.ts';

type Props = { balances: Book; transfers: Transfer[]; people: Record<string, string | null>; me: string };

/** My side of the group per currency, then what the others still owe each other. */
export function Balances({ balances, transfers, people, me }: Props) {
  const name = (did: string) => shortName(did, people, me);
  const mine = Object.keys(balances)
    .sort()
    .map((currency) => ({ currency, net: balances[currency]![me] ?? 0 }))
    .filter((b) => b.net !== 0);
  const others = transfers.filter((t) => t.from !== me && t.to !== me);

  return (
    <aside aria-label="Balances" className="stack-sm">
      {mine.length === 0 && (
        <section className="balance-card" style={{ background: '#ECE6FF' }}>
          <span className="tile-label">Your balance in this group</span>
          <span className="display lg">All square</span>
        </section>
      )}
      {mine.map(({ currency, net }) => {
        const owed = net > 0;
        const lines = transfers.filter((t) => t.currency === currency && (owed ? t.to === me : t.from === me));
        return (
          <section key={currency} className={`balance-card ${owed ? 'pos' : 'neg'}`}>
            <span className="tile-label">{owed ? "You're owed in this group" : 'You owe in this group'}</span>
            <span className="display lg balance-amount">{money(Math.abs(net), currency)}</span>
            <div className="balance-lines">
              {lines.map((t) => (
                <div key={`${t.from}-${t.to}`} className="balance-line">
                  <span>{owed ? `${name(t.from)} owes you` : `You owe ${name(t.to)}`}</span>
                  <span className="mono">{money(t.amount, currency)}</span>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      {others.length > 0 && (
        <section className="card balance-others">
          <span className="tile-label">Between the others</span>
          {others.map((t) => (
            <div key={`${t.currency}-${t.from}-${t.to}`} className="balance-line">
              <span>
                {name(t.from)} pays {name(t.to)}
              </span>
              <span className="mono">{money(t.amount, t.currency)}</span>
            </div>
          ))}
        </section>
      )}
    </aside>
  );
}
