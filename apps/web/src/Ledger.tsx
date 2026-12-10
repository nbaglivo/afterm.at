import type { LedgerItem } from '@aftermath/shared/ledger';
import { type Expense, type Payment, allocate } from '@aftermath/shared/split';
import type { Confirmation } from './api.ts';
import { Avatar, Link } from './bits.tsx';
import { ConfirmButton, StatusBadge } from './Confirm.tsx';
import { money, shortDate, shortName } from './look.ts';
import { paths } from './router.ts';
import { useI18n } from './i18n/index.tsx';

type People = Record<string, string | null>;

type Side = 'lent' | 'justYou' | 'owe' | 'notInvolved' | 'paid' | 'got';

/** What an item means for me: what I lent, owe, paid or got. */
export function mySide(record: Expense | Payment, me: string): { side: Side; amount?: number; tone: '' | 'pos' | 'neg' } {
  if (record.$type === 'at.afterm.expense') {
    const share = allocate(record.amount, record.split).find((s) => s.member === me)?.amount ?? 0;
    if (record.paidBy === me) {
      const lent = record.amount - share;
      return lent > 0 ? { side: 'lent', amount: lent, tone: 'pos' } : { side: 'justYou', tone: '' };
    }
    return share > 0 ? { side: 'owe', amount: share, tone: 'neg' } : { side: 'notInvolved', tone: '' };
  }
  if (record.from === me) return { side: 'paid', amount: record.amount, tone: 'pos' };
  if (record.to === me) return { side: 'got', amount: record.amount, tone: 'neg' };
  return { side: 'notInvolved', tone: '' };
}

/** The content to show: the current one, or the last before a delete. */
export const shownRecord = (item: LedgerItem) =>
  item.current ?? [...item.history].reverse().find((h) => h.record)?.record ?? null;

type Props = {
  group: string;
  items: LedgerItem[];
  me: string;
  members: string[];
  people: People;
  avatars?: Record<string, string>;
  confirmations?: Record<string, Confirmation>;
  /** The uri being confirmed right now. */
  confirming?: string | null;
  onConfirm?: (item: LedgerItem) => void;
};

export function Ledger({ group, items, me, members, people, avatars, confirmations = {}, confirming = null, onConfirm }: Props) {
  const { t, locale } = useI18n();
  if (items.length === 0) return <p className="muted empty">{t.ledger.empty}</p>;
  const color = (did: string) => members.indexOf(did);
  return (
    <div className="table-scroll">
      <table className="ledger">
        <thead>
          <tr>
            <th>{t.ledger.date}</th>
            <th>{t.ledger.what}</th>
            <th>{t.common.paidBy}</th>
            <th className="num">{t.ledger.total}</th>
            <th className="num">{t.ledger.yourSide}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const r = shownRecord(item);
            if (!r) return null;
            const payer = r.$type === 'at.afterm.expense' ? r.paidBy : r.from;
            const side = mySide(r, me);
            const mine = confirmations[item.uri]?.mine ?? null;
            const what =
              r.$type === 'at.afterm.expense'
                ? r.title
                : t.ledger.paid(r.from === me ? null : shortName(r.from, people), r.to === me ? null : shortName(r.to, people));
            return (
              <tr key={item.uri} className={item.deleted ? 'deleted' : ''}>
                <td className="mono muted nowrap">{shortDate(item.createdAt, locale)}</td>
                <td className="what">
                  <Link to={paths.item(group, item.uri)}>{what}</Link>
                  {r.$type === 'at.afterm.payment' && r.note && <span className="muted"> — {r.note}</span>}
                  {item.deleted ? (
                    <span className="tag">{t.ledger.deleted}</span>
                  ) : (
                    item.history.length > 1 && <span className="tag">{t.ledger.edited}</span>
                  )}
                  {mine && (
                    <>
                      <StatusBadge mine={mine} />
                      {onConfirm && <ConfirmButton mine={mine} busy={confirming === item.uri} onClick={() => onConfirm(item)} />}
                    </>
                  )}
                </td>
                <td>
                  <span className="payer">
                    <Avatar did={payer} people={people} index={color(payer)} size={24} src={avatars?.[payer]} />
                    {shortName(payer, people, me, t.common.you)}
                  </span>
                </td>
                <td className="num mono">{money(r.amount, r.currency)}</td>
                <td className="num">
                  <span className={`chip ${item.deleted ? '' : side.tone}`}>
                    {t.ledger.side[side.side]}
                    {side.amount !== undefined && ` ${money(side.amount, r.currency)}`}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
