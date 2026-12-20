import { useEffect, useRef, useState } from 'react';
import { type GroupInfo, type GroupSummary, type Invite, type SearchState, api } from './api.ts';
import { useApprovals } from './approvals.tsx';
import { ApprovalStatus, useKeptFocus } from './ApprovalStatus.tsx';
import { Arrow, Button, Link } from './bits.tsx';
import { connecting, createdGroup } from './connect.ts';
import { HeroBubbles } from './Flourish.tsx';
import { CARD, byMagnitude, money, monthName, monthStart, pick, shortName } from './look.ts';
import { groupName } from './names.ts';
import { navigate, paths } from './router.ts';
import { Bone, GroupCardsSkeleton } from './Skeleton.tsx';
import { type Returned, type Step, Welcome, readReturned, welcomeSteps } from './Welcome.tsx';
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

function GroupCard({ info, summary, index }: { info: GroupInfo; summary?: GroupSummary; index: number }) {
  const { t } = useI18n();
  const chips = summary ? byMagnitude(summary.balance) : [];
  return (
    <Link to={paths.group(info.did)} className="group-card" style={{ background: pick(CARD, index) }}>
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

/** What a sign-in started from the welcome screen adds to the address, besides `?error=`. */
const BACK = ['welcome', 'connected', 'group'] as const;
/** How long the welcome screen may wait for its answers: past it, Home tells what a sign-in left to tell. */
const WAIT_MS = 5000;

export function Home({ me }: { me: string }) {
  const { t: dict, locale } = useI18n();
  const failed = useRedirectError(BACK);
  const [returned] = useState(() => readReturned(location.search ?? '', failed));
  // The welcome screen's steps, once known: null when it doesn't show. Its search choice comes with them.
  const [steps, setSteps] = useState<Step[] | null>();
  const [search, setSearch] = useState<SearchState>('unavailable');
  // Where the welcome screen opens, if not at its first step.
  const [resumed, setResumed] = useState<Returned | null>(returned);
  const [closed, setClosed] = useState(false);
  const groupsTitle = useRef<HTMLHeadingElement>(null);
  const [groups, setGroups] = useState<GroupInfo[] | null>(null);
  const [loaded, setSummary] = useState<GroupSummary[] | null>(null);
  const summary = loaded ?? [];
  const loading = loaded === null;
  const [invites, setInvites] = useState<Invite[]>([]);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (returned) connecting.clear();
    const groups = api.groups();
    const invites = api.invites();
    groups.then((r) => setGroups(r.groups), setError);
    api.summary(monthStart()).then((r) => setSummary(r.groups), () => setSummary([]));
    invites.then((r) => setInvites(r.invites), () => setInvites([]));
    // Decided once, beside the rest: if any of it fails or takes too long, the welcome screen waits for
    // another visit.
    let decided = false;
    const decide = (steps: Step[] | null) => {
      if (decided) return;
      decided = true;
      clearTimeout(timer);
      setSteps(steps);
    };
    const timer = setTimeout(() => decide(null), WAIT_MS);
    Promise.all([api.welcome(), api.groupSearch(), api.connections(), groups, invites]).then(
      ([{ seen }, { search }, { connections }, g, i]) => {
        setSearch(search);
        for (const group of g.groups) if (group.connected) createdGroup.clear(group.did);
        // A group created there but not finished: like coming back to that step.
        const back = returned ?? (createdGroup.get('welcome-add') ? { step: 'add' as const, unfinished: true as const } : null);
        setResumed(back);
        decide(
          welcomeSteps({
            seen,
            search,
            assistants: connections.length,
            groups: g.groups.length,
            invites: i.invites.length,
            otherReturn: failed !== null && !returned,
            returned: back
          })
        );
      },
      () => decide(null)
    );
    return () => {
      decided = true;
      clearTimeout(timer);
    };
  }, [failed, returned]);

  // Closing gives the focus back to what had it; if nothing did, it goes to the groups.
  useEffect(() => {
    if (closed && document.activeElement === document.body) groupsTitle.current?.focus({ preventScroll: true });
  }, [closed]);

  const { of, revision } = useApprovals();
  // Again when a group connects, keeping what shows, and without deciding on the welcome screen again.
  const known = useRef(revision);
  useEffect(() => {
    if (revision === known.current) return;
    known.current = revision;
    api.groups().then((r) => setGroups(r.groups), () => {});
    api.summary(monthStart()).then((r) => setSummary(r.groups), () => {});
    api.invites().then((r) => setInvites(r.invites), () => {});
  }, [revision]);

  // An invite accepted here opens its group once connected, while the person is still here.
  const [accepted, setAccepted] = useState<string[]>([]);
  const opened = accepted.find((did) => of(did)?.kind === 'connected');
  useEffect(() => {
    if (opened) navigate(paths.group(opened));
  }, [opened]);
  const t = totals(summary);
  const main = mainCurrency(t);
  const net = (t.owed[main] ?? 0) - (t.owe[main] ?? 0);
  // Settle up where my balance in the main currency weighs most.
  const settleIn = [...summary].sort((x, y) => Math.abs(y.balance[main] ?? 0) - Math.abs(x.balance[main] ?? 0))[0];
  const settleable = settleIn && (settleIn.balance[main] ?? 0) !== 0;

  return (
    <div className="stack">
      {/* The welcome screen tells its own returns, unless it doesn't show. */}
      {failed && (!returned || steps === null) && (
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

      {invites.length > 0 && (
        <section className="stack-sm" aria-label={dict.home.invites}>
          <h2 className="display md">{dict.home.invites}</h2>
          <ul className="invite-list">
            {invites.map((i) => (
              <InviteRow key={i.group.did} invite={i} onAccept={() => setAccepted((a) => [...a, i.group.did])} />
            ))}
          </ul>
        </section>
      )}

      <section className="stack-sm">
        <div className="section-head">
          <h2 ref={groupsTitle} tabIndex={-1} className="display md">
            {dict.home.yourGroups}
          </h2>
          <Link to={paths.groups} className={groups?.length === 0 ? 'btn btn-dark' : 'btn btn-soft btn-sm'}>
            {dict.home.manage}
          </Link>
        </div>
        {groups === null ? (
          <GroupCardsSkeleton />
        ) : groups.length === 0 ? (
          <p className="muted">{dict.home.noGroups}</p>
        ) : (
          <div className="group-grid">
            {groups.map((g, i) => (
              <GroupCard key={g.did} info={g} summary={summary.find((s) => s.did === g.did)} index={i} />
            ))}
          </div>
        )}
      </section>
      {error !== null && <p className="error">{errorText(dict, error)}</p>}
      {steps && !closed && <Welcome steps={steps} search={search} returned={resumed} groups={groups ?? []} onClose={() => setClosed(true)} />}
    </div>
  );
}

/** An invite: Accept, then how the group's approval goes, in place. */
function InviteRow({ invite: i, onAccept }: { invite: Invite; onAccept: () => void }) {
  const { t } = useI18n();
  const { of, accept } = useApprovals();
  const approval = of(i.group.did)?.kind;
  const keep = useKeptFocus<HTMLLIElement>(approval);
  return (
    <li {...keep} tabIndex={-1} className="card invite">
      <div>
        <strong>{groupName(i.group)}</strong> {t.home.invitedYou}
        {i.message && <span className="muted"> — “{i.message}”</span>}
      </div>
      {/* Read out as it changes: how the group's approval goes. */}
      <div className="approval-place" aria-live="polite">
        {!approval && (
          <Button
            className="btn btn-dark"
            onClick={() => {
              // In the press itself, or the browser blocks the new tab.
              accept(i);
              onAccept();
            }}
          >
            {t.home.accept}
          </Button>
        )}
        <ApprovalStatus group={i.group} />
      </div>
    </li>
  );
}
