import type { Balances as Book } from '@aftermath/shared/balances';
import { formatAmount } from '@aftermath/shared/money';
import type { Transfer } from '@aftermath/shared/settle';
import { nameOf } from './names.ts';

type Props = { balances: Book; transfers: Transfer[]; people: Record<string, string | null> };

export function Balances({ balances, transfers, people }: Props) {
  const currencies = Object.keys(balances).sort();
  return (
    <section aria-label="Balances">
      <h2>Balances</h2>
      {currencies.length === 0 && <p className="muted">All settled.</p>}
      {currencies.map((currency) => {
        const book = Object.entries(balances[currency]!).filter(([, v]) => v !== 0);
        const moves = transfers.filter((t) => t.currency === currency);
        return (
          <div key={currency}>
            <h3>{currency}</h3>
            {book.length === 0 ? (
              <p className="muted">All settled.</p>
            ) : (
              <table>
                <tbody>
                  {book
                    .sort(([, x], [, y]) => y - x)
                    .map(([did, net]) => (
                      <tr key={did}>
                        <td>{nameOf(did, people)}</td>
                        <td>{net > 0 ? 'is owed' : 'owes'}</td>
                        <td className={`amount ${net > 0 ? 'pos' : 'neg'}`}>{formatAmount(Math.abs(net), currency)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}
            {moves.length > 0 && (
              <>
                <h4>To settle up</h4>
                <ul className="list">
                  {moves.map((t) => (
                    <li key={`${t.from}-${t.to}`}>
                      <span>
                        {nameOf(t.from, people)} pays {nameOf(t.to, people)}
                      </span>
                      <span className="amount">{formatAmount(t.amount, currency)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
