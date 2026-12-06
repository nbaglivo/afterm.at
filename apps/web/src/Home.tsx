import { useEffect, useMemo, useState } from 'react';
import { type GroupInfo, type GroupSummary, type Invite, api, go } from './api.ts';
import { Arrow, Link } from './bits.tsx';
import { type Bubble, HeroBubbles } from './Flourish.tsx';
import { emojiFor } from './motion.ts';
import { CARD, byMagnitude, money, monthName, monthStart, pick, shortName } from './look.ts';
import { groupName } from './names.ts';
import { paths } from './router.ts';

type Totals = { owed: Record<string, number>; owe: Record<string, number>; spent: Record<string, number> };

function totals(groups: GroupSummary[]): Totals {
  const t: Totals = { owed: {}, owe: {}, spent: {} };
  const add = (book: Record<string, number>, c: string, v: number) => (book[c] = (book[c] ?? 0) + v);
  for (const g of groups) {
    for (const [c, v] of Object.entries(g.balance)) add(v > 0 ? t.owed : t.owe, c, Math.abs(v));
    for (const [c, v] of Object.entries(g.spent)) add(t.spent, c, v);
  }
  return t;
}

/** The currency most money moves in: it gets the big numbers, the rest a line each. */
function mainCurrency(t: Totals): string {
  const weight: Record<string, number> = {};
  for (const book of [t.owed, t.owe, t.spent]) for (const [c, v] of Object.entries(book)) weight[c] = (weight[c] ?? 0) + v;
  return byMagnitude(weight)[0]?.[0] ?? 'EUR';
}

function Others({ book, main }: { book: Record<string, number>; main: string }) {
  const rest = byMagnitude(book).filter(([c]) => c !== main);
  if (!rest.length) return null;
  return <span className="tile-more">{rest.map(([c, v]) => `+ ${money(v, c)}`).join(' · ')}</span>;
}

function headline(net: number, currency: string, anyActivity: boolean) {
  if (net > 0) return `You're owed ${money(net, currency)}`;
  if (net < 0) return `You owe ${money(-net, currency)}`;
  return anyActivity ? "You're all square" : 'Nothing to split yet';
}

function GroupCard({ info, summary, index }: { info: GroupInfo; summary?: GroupSummary; index: number }) {
  const chips = summary ? byMagnitude(summary.balance) : [];
  return (
    <Link to={paths.group(info.did)} className="group-card" style={{ background: pick(CARD, index) }}>
      <div className="group-card-top">
        <span className="group-card-name">{groupName(info)}</span>
        {summary && <span className="small-note">{summary.members === 1 ? '1 person' : `${summary.members} people`}</span>}
      </div>
      <div className="chip-row">
        {!summary ? (
          <span className="chip">{info.connected === false ? 'connect to open' : '…'}</span>
        ) : chips.length === 0 ? (
          <span className="chip">all settled up</span>
        ) : (
          chips.map(([c, v]) => (
            <span key={c} className={`chip ${v > 0 ? 'pos' : 'neg'}`}>
              {v > 0 ? `you're owed ${money(v, c)}` : `you owe ${money(-v, c)}`}
            </span>
          ))
        )}
      </div>
    </Link>
  );
}

/** The latest expenses across groups, newest first, as hero bubbles. */
function bubblesOf(groups: GroupSummary[], me: string): Bubble[] {
  return groups
    .flatMap((g) => g.recent ?? [])
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt))
    .slice(0, 12)
    .map((e) => ({
      emoji: emojiFor(e.title),
      who: shortName(e.paidBy, { [e.paidBy]: e.paidByHandle }, me),
      what: `${e.title} · ${money(e.amount, e.currency)}`
    }));
}

export function Home({ me }: { me: string }) {
  const [groups, setGroups] = useState<GroupInfo[] | null>(null);
  const [summary, setSummary] = useState<GroupSummary[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.groups().then((r) => setGroups(r.groups), (e) => setError(e.message));
    api.summary(monthStart()).then((r) => setSummary(r.groups), () => setSummary([]));
    api.invites().then((r) => setInvites(r.invites), () => setInvites([]));
  }, []);

  const act = (p: Promise<{ url: string }>) => p.then((r) => go(r.url), (e) => setError(e.message));
  const t = totals(summary);
  const main = mainCurrency(t);
  const net = (t.owed[main] ?? 0) - (t.owe[main] ?? 0);
  // Settle up where my balance in the main currency weighs most.
  const settleIn = [...summary].sort((x, y) => Math.abs(y.balance[main] ?? 0) - Math.abs(x.balance[main] ?? 0))[0];
  const settleable = settleIn && (settleIn.balance[main] ?? 0) !== 0;
  const bubbles = useMemo(() => bubblesOf(summary, me), [summary, me]);

  return (
    <div className="stack">
      <section className="hero">
        <HeroBubbles bubbles={bubbles} />
        <div className="hero-text">
          <p className="hero-kicker">
            {summary.length ? `Across your ${summary.length === 1 ? 'group' : `${summary.length} groups`}` : 'Split the bill, keep the friends'}
          </p>
          <h1 className="display xl">{headline(net, main, summary.length > 0)}</h1>
        </div>
        {settleable && (
          <Link to={paths.settle(settleIn.did)} className="btn btn-dark btn-lg">
            Settle up
            <Arrow />
          </Link>
        )}
      </section>

      <div className="tiles">
        <div className="tile" style={{ background: '#DDF4EB' }}>
          <span className="tile-label">Owed to you</span>
          <span className="tile-value pos">{money(t.owed[main] ?? 0, main)}</span>
          <Others book={t.owed} main={main} />
        </div>
        <div className="tile" style={{ background: '#FFE8D9' }}>
          <span className="tile-label">You owe</span>
          <span className="tile-value neg">{money(t.owe[main] ?? 0, main)}</span>
          <Others book={t.owe} main={main} />
        </div>
        <div className="tile" style={{ background: '#ECE6FF' }}>
          <span className="tile-label">Spent together in {monthName()}</span>
          <span className="tile-value">{money(t.spent[main] ?? 0, main)}</span>
          <Others book={t.spent} main={main} />
        </div>
      </div>

      {invites.length > 0 && (
        <section className="stack-sm" aria-label="Invites">
          <h2 className="display md">Invites</h2>
          <ul className="invite-list">
            {invites.map((i) => (
              <li key={i.group.did} className="card invite">
                <div>
                  <strong>{groupName(i.group)}</strong> invited you
                  {i.message && <span className="muted"> — “{i.message}”</span>}
                </div>
                <button className="btn btn-dark" onClick={() => act(api.accept(i.group.did, i.uri))}>
                  Accept
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="stack-sm">
        <h2 className="display md">Your groups</h2>
        {groups === null ? (
          <p className="muted">Loading…</p>
        ) : groups.length === 0 ? (
          <p className="muted">
            No groups yet. <Link to={paths.newGroup}>Start one</Link>.
          </p>
        ) : (
          <div className="group-grid">
            {groups.map((g, i) => (
              <GroupCard key={g.did} info={g} summary={summary.find((s) => s.did === g.did)} index={i} />
            ))}
          </div>
        )}
      </section>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
