import { useState } from 'react';
import { Balances } from './Balances.tsx';
import { Avatar, GearIcon, Link, Plus } from './bits.tsx';
import { ConsentNotice, isConsent, useConfirm } from './Confirm.tsx';
import { InviteForm } from './InviteForm.tsx';
import { Ledger } from './Ledger.tsx';
import { byMagnitude, money, monthName, monthStart, namesList } from './look.ts';
import { groupName } from './names.ts';
import { paths } from './router.ts';
import { GroupPageSkeleton } from './Skeleton.tsx';
import { GroupGate, useGroup } from './useGroup.tsx';
import { errorText, useI18n } from './i18n/index.tsx';

export function GroupPage({ group, me }: { group: string; me: string }) {
  const state = useGroup(group);
  const { t, locale } = useI18n();
  const words = { you: t.common.you, and: t.common.and };
  const [inviting, setInviting] = useState(false);
  const confirmer = useConfirm(group, state.reload);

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
                  <Link to={paths.home}>{t.common.groups}</Link> / {groupName(view.group)}
                </span>
                <h1 className="display xl">{groupName(view.group)}</h1>
                <div className="members">
                  <div className="avatar-stack">
                    {members.map((d, i) => (
                      <Avatar key={d} did={d} people={view.people} index={i} ring="#FFE4EE" src={view.avatars?.[d]} />
                    ))}
                  </div>
                  <span className="hero-kicker">
                    {namesList(members, view.people, me, words)}
                    {admins.length > 0 && (
                      <span className="muted">
                        {' '}
                        · {t.group.admins(admins.length)}: {namesList(admins, view.people, me, words)}
                      </span>
                    )}
                  </span>
                </div>
              </div>
              <div className="hero-actions">
                <Link to={paths.addExpense(group)} className="btn btn-dark btn-md">
                  <Plus />
                  {t.common.addExpense}
                </Link>
                <Link to={paths.settle(group)} className="btn btn-white btn-md">
                  {t.common.settleUp}
                </Link>
                {view.me.isAdmin && (
                  <button className="btn btn-white btn-md" aria-expanded={inviting} onClick={() => setInviting((v) => !v)}>
                    {t.group.invitePeople}
                  </button>
                )}
                <Link to={paths.groupSettings(group)} className="btn btn-white btn-md btn-icon" aria-label={t.group.settings} title={t.group.settings}>
                  <GearIcon />
                </Link>
              </div>
            </header>
            {view.me.isAdmin && inviting && <InviteForm group={group} />}

            <div className="columns">
              <section className="card ledger-card">
                <div className="card-head">
                  <h2 className="display md">{t.group.expenses}</h2>
                  <span className="mono small-note">
                    {monthName(locale)} · {spentLine}
                  </span>
                </div>
                {isConsent(confirmer.error) ? (
                  <ConsentNotice />
                ) : (
                  confirmer.error !== null && <p className="error">{errorText(t, confirmer.error)}</p>
                )}
                <Ledger
                  group={group}
                  items={view.items}
                  me={me}
                  members={members}
                  people={view.people}
                  avatars={view.avatars}
                  confirmations={view.confirmations}
                  confirming={confirmer.busy}
                  onConfirm={(i) => confirmer.confirm(i.uri, i.versionCid)}
                />
              </section>
              <Balances balances={view.balances} transfers={view.transfers} people={view.people} me={me} />
            </div>
          </div>
        );
      }}
    </GroupGate>
  );
}
