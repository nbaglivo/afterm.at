import { useEffect, useRef, useState } from 'react';
import { type GroupInfo, type GroupSummary, type Invite, api, go } from './api.ts';
import { AssistantsCard } from './AssistantsCard.tsx';
import { Arrow, Button, Link } from './bits.tsx';
import { HeroBubbles } from './Flourish.tsx';
import { FoundGroups } from './FoundGroups.tsx';
import { GroupTiles, type TilesInitial, connecting } from './GroupTiles.tsx';
import { CARD, byMagnitude, money, monthName, monthStart, pick, shortName } from './look.ts';
import { groupName } from './names.ts';
import { paths } from './router.ts';
import { Bone, GroupCardsSkeleton } from './Skeleton.tsx';
import { type Dict, errorText, useI18n, useRedirectError } from './i18n/index.tsx';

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

function headline(t: Dict, net: number, currency: string, anyActivity: boolean) {
  if (net > 0) return t.home.owedHeadline(money(net, currency));
  if (net < 0) return t.home.oweHeadline(money(-net, currency));
  return anyActivity ? t.home.square : t.home.nothing;
}

function GroupCard({ info, summary, index, fresh }: { info: GroupInfo; summary?: GroupSummary; index: number; fresh?: boolean }) {
  const { t } = useI18n();
  const chips = summary ? byMagnitude(summary.balance) : [];
  return (
    <Link
      to={paths.group(info.did)}
      className={fresh ? 'group-card card-new card-rise' : 'group-card'}
      style={{ background: pick(CARD, index) }}
    >
      <div className="group-card-top">
        <span className="group-card-name">{groupName(info)}</span>
        {summary && <span className="small-note">{t.home.people(summary.members)}</span>}
      </div>
      {summary && summary.pending > 0 && <span className="badge badge-unconfirmed">{t.home.pending(summary.pending)}</span>}
      <div className="chip-row">
        {!summary ? (
          info.connected === false ? <span className="chip">{t.home.connectToOpen}</span> : <Bone w={150} h={30} r={999} />
        ) : chips.length === 0 ? (
          <span className="chip">{t.home.allSettled}</span>
        ) : (
          chips.map(([c, v]) => (
            <span key={c} className={`chip ${v > 0 ? 'pos' : 'neg'}`}>
              {v > 0 ? t.home.chipOwed(money(v, c)) : t.home.chipOwe(money(-v, c))}
            </span>
          ))
        )}
      </div>
    </Link>
  );
}

/** Where a group sign-in from Home left the browser: `?connected=` or `?group=`. */
const BACK = ['connected', 'group'] as const;

export function Home({ me }: { me: string }) {
  const { t: dict, locale } = useI18n();
  const failed = useRedirectError(BACK);
  const [back] = useState(() => {
    const query = new URLSearchParams(location.search ?? '');
    return { connected: query.get('connected'), group: query.get('group'), tried: connecting.get() };
  });
  useEffect(connecting.clear, []);
  // A group sign-in that went wrong is told in the connect tile, not in a banner, when this tab started
  // it for that group; otherwise the banner names no group.
  const initial: TilesInitial | undefined =
    (failed === 'NotAMember' || failed === 'GroupSignIn') && back.group && back.group === back.tried
      ? { open: 'connect', error: failed, group: back.group }
      : undefined;
  const inTile = initial !== undefined;
  const [groups, setGroups] = useState<GroupInfo[] | null>(null);
  const [loaded, setSummary] = useState<GroupSummary[] | null>(null);
  const summary = loaded ?? [];
  const loading = loaded === null;
  const [invites, setInvites] = useState<Invite[]>([]);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    api.groups().then((r) => setGroups(r.groups), setError);
    api.summary(monthStart()).then((r) => setSummary(r.groups), () => setSummary([]));
    api.invites().then((r) => setInvites(r.invites), () => setInvites([]));
  }, []);

  const yourGroups = useRef<HTMLHeadingElement>(null);
  const [accepting, setAccepting] = useState<string | null>(null);
  const accept = (i: Invite) => {
    setAccepting(i.group.did);
    api.accept(i.group.did, i.uri).then(
      (r) => go(r.url),
      (e) => {
        setError(e);
        setAccepting(null);
      }
    );
  };
  const t = totals(summary);
  const main = mainCurrency(t);
  const net = (t.owed[main] ?? 0) - (t.owe[main] ?? 0);
  // Settle up where my balance in the main currency weighs most.
  const settleIn = [...summary].sort((x, y) => Math.abs(y.balance[main] ?? 0) - Math.abs(x.balance[main] ?? 0))[0];
  const settleable = settleIn && (settleIn.balance[main] ?? 0) !== 0;

  return (
    <div className="stack">
      {failed && !inTile && (
        <p className="card banner error" role="alert">
          {dict.errors[failed]}
        </p>
      )}
      <section className="hero" aria-busy={loading || undefined}>
        <HeroBubbles />
        {loading ? (
          <div className="hero-text" style={{ flex: '1 1 280px' }}>
            <Bone w={170} h={15} />
            <Bone w="65%" h={52} r={12} />
          </div>
        ) : (
          <div className="hero-text">
            {summary.length > 0 && <p className="hero-kicker">{dict.home.across(summary.length)}</p>}
            <h1 className="display xl">{headline(dict, net, main, summary.length > 0)}</h1>
          </div>
        )}
        {settleable && (
          <Link to={paths.settle(settleIn.did)} className="btn btn-dark btn-lg">
            {dict.common.settleUp}
            <Arrow />
          </Link>
        )}
      </section>

      <div className="tiles">
        <div className="tile" style={{ background: '#DDF4EB' }}>
          <span className="tile-label">{dict.home.owedToYou}</span>
          {loading ? <Bone w={130} h={28} /> : <span className="tile-value pos">{money(t.owed[main] ?? 0, main)}</span>}
          <Others book={t.owed} main={main} />
        </div>
        <div className="tile" style={{ background: '#FFE8D9' }}>
          <span className="tile-label">{dict.home.youOwe}</span>
          {loading ? <Bone w={130} h={28} /> : <span className="tile-value neg">{money(t.owe[main] ?? 0, main)}</span>}
          <Others book={t.owe} main={main} />
        </div>
        <div className="tile" style={{ background: '#ECE6FF' }}>
          <span className="tile-label">{dict.home.spentIn(monthName(locale))}</span>
          {loading ? <Bone w={130} h={28} /> : <span className="tile-value">{money(t.spent[main] ?? 0, main)}</span>}
          <Others book={t.spent} main={main} />
        </div>
      </div>

      <AssistantsCard />

      {invites.length > 0 && (
        <section className="stack-sm" aria-label={dict.home.invites}>
          <h2 className="display md">{dict.home.invites}</h2>
          <ul className="invite-list">
            {invites.map((i) => (
              <li key={i.group.did} className="card invite">
                <div>
                  <strong>{groupName(i.group)}</strong> {dict.home.invitedYou}
                  {i.message && <span className="muted"> — “{i.message}”</span>}
                </div>
                <Button
                  className="btn btn-dark"
                  busy={accepting === i.group.did}
                  disabled={accepting !== null}
                  onClick={() => accept(i)}
                >
                  {dict.home.accept}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="stack-sm">
        <h2 ref={yourGroups} tabIndex={-1} className="display md">
          {dict.home.yourGroups}
        </h2>
        {groups === null ? (
          <GroupCardsSkeleton />
        ) : groups.length === 0 ? (
          <p className="muted">{dict.home.noGroups}</p>
        ) : (
          <div className="group-grid">
            {groups.map((g, i) => (
              <GroupCard
                key={g.did}
                info={g}
                summary={summary.find((s) => s.did === g.did)}
                index={i}
                fresh={g.did === back.connected}
              />
            ))}
          </div>
        )}
        <FoundGroups heading={yourGroups} />
        <GroupTiles groups={groups ?? []} initial={initial} />
      </section>
      {error !== null && <p className="error">{errorText(dict, error)}</p>}
    </div>
  );
}
