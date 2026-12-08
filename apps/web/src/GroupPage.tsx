import { useState } from 'react';
import { Balances } from './Balances.tsx';
import { Avatar, Link, Plus } from './bits.tsx';
import { InviteForm } from './InviteForm.tsx';
import { Ledger } from './Ledger.tsx';
import { byMagnitude, money, monthName, monthStart, namesList } from './look.ts';
import { groupName } from './names.ts';
import { paths } from './router.ts';
import { GroupPageSkeleton } from './Skeleton.tsx';
import { GroupGate, useGroup } from './useGroup.tsx';
import { useLocale } from './i18n/index.tsx';

export function GroupPage({ group, me }: { group: string; me: string }) {
  const state = useGroup(group);
  const locale = useLocale();
  const [inviting, setInviting] = useState(false);

  return (
    <GroupGate group={group} state={state} skeleton={<GroupPageSkeleton />}>
      {(view) => {
        const members = view.members.map((m) => m.did);
        const since = monthStart();
        const spent: Record<string, number> = {};
        for (const i of view.items)
          if (!i.deleted && i.current?.$type === 'at.afterm.expense' && i.createdAt >= since)
            spent[i.current.currency] = (spent[i.current.currency] ?? 0) + i.current.amount;
        const spentLine = byMagnitude(spent).map(([c, v]) => money(v, c)).join(' · ') || money(0, 'EUR');
        const admins = view.members.filter((m) => m.roles.includes('admin')).map((m) => m.did);

        return (
          <div className="stack">
            <header className="hero hero-pink">
              <div className="hero-text">
                <span className="crumbs">
                  <Link to={paths.home}>Groups</Link> / {groupName(view.group)}
                </span>
                <h1 className="display xl">{groupName(view.group)}</h1>
                <div className="members">
                  <div className="avatar-stack">
                    {members.map((d, i) => (
                      <Avatar key={d} did={d} people={view.people} index={i} ring="#FFE4EE" />
                    ))}
                  </div>
                  <span className="hero-kicker">
                    {namesList(members, view.people, me)}
                    {admins.length > 0 && (
                      <span className="muted"> · admin{admins.length > 1 ? 's' : ''}: {namesList(admins, view.people, me)}</span>
                    )}
                  </span>
                </div>
              </div>
              <div className="hero-actions">
                <Link to={paths.addExpense(group)} className="btn btn-dark btn-md">
                  <Plus />
                  Add expense
                </Link>
                <Link to={paths.settle(group)} className="btn btn-white btn-md">
                  Settle up
                </Link>
                {view.me.isAdmin && (
                  <button className="btn btn-white btn-md" aria-expanded={inviting} onClick={() => setInviting((v) => !v)}>
                    Invite people
                  </button>
                )}
              </div>
            </header>
            {view.me.isAdmin && inviting && <InviteForm group={group} />}

            <div className="columns">
              <section className="card ledger-card">
                <div className="card-head">
                  <h2 className="display md">Expenses</h2>
                  <span className="mono small-note">
                    {monthName(locale)} · {spentLine}
                  </span>
                </div>
                <Ledger group={group} items={view.items} me={me} members={members} people={view.people} />
              </section>
              <Balances balances={view.balances} transfers={view.transfers} people={view.people} me={me} />
            </div>
          </div>
        );
      }}
    </GroupGate>
  );
}
