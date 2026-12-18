import { useEffect, useState } from 'react';
import { usualCurrency } from '@afterm.at/shared/ledger';
import { type GroupInfo, api } from './api.ts';
import { Link, PageHead } from './bits.tsx';
import { ExpenseForm } from './ExpenseForm.tsx';
import { GroupCardsSkeleton } from './Skeleton.tsx';
import { CARD, pick } from './look.ts';
import { groupName } from './names.ts';
import { navigate, paths } from './router.ts';
import { GroupGate, useGroup } from './useGroup.tsx';
import { useT } from './i18n/index.tsx';

export function AddExpense({ group, me }: { group: string; me: string }) {
  const t = useT();
  const state = useGroup(group);
  return (
    <div className="narrow stack">
      <GroupGate group={group} state={state}>
        {(view) => (
          <>
            <PageHead
              crumbs={<><Link to={paths.group(group)}>{groupName(view.group)}</Link> / {t.common.newExpense}</>}
              title={t.addExpense.title}
            />
            <ExpenseForm
              title={t.addExpense.formTitle}
              submitLabel={t.addExpense.submit}
              me={me}
              members={view.members.map((m) => m.did)}
              people={view.people}
              avatars={view.avatars}
              defaultCurrency={usualCurrency(view.items)}
              onSubmit={async (draft) => {
                await api.addExpense(group, draft);
                navigate(paths.group(group));
              }}
              onCancel={() => navigate(paths.group(group))}
            />
          </>
        )}
      </GroupGate>
    </div>
  );
}

/** Add expense from outside a group: pick the group first. */
export function PickGroup() {
  const t = useT();
  const [groups, setGroups] = useState<GroupInfo[] | null>(null);
  useEffect(() => {
    api.groups().then((r) => setGroups(r.groups), () => setGroups([]));
  }, []);
  return (
    <div className="narrow stack">
      <PageHead
        crumbs={<><Link to={paths.home}>{t.common.overview}</Link> / {t.common.newExpense}</>}
        title={t.addExpense.pickTitle}
      />
      {groups === null ? (
        <GroupCardsSkeleton chips={false} />
      ) : groups.length === 0 ? (
        <p className="muted">
          {t.addExpense.noGroups} <Link to={paths.newGroup}>{t.common.startOne}</Link>.
        </p>
      ) : (
        <div className="group-grid">
          {groups.map((g, i) => (
            <Link key={g.did} to={paths.addExpense(g.did)} className="group-card" style={{ background: pick(CARD, i) }}>
              <span className="group-card-name">{groupName(g)}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
