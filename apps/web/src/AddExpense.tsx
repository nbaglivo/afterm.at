import { useEffect, useState } from 'react';
import { type GroupInfo, api } from './api.ts';
import { Link, PageHead } from './bits.tsx';
import { ExpenseForm } from './ExpenseForm.tsx';
import { GroupCardsSkeleton } from './Skeleton.tsx';
import { CARD, pick } from './look.ts';
import { groupName } from './names.ts';
import { navigate, paths } from './router.ts';
import { GroupGate, useGroup } from './useGroup.tsx';

export function AddExpense({ group, me }: { group: string; me: string }) {
  const state = useGroup(group);
  return (
    <div className="narrow stack">
      <GroupGate group={group} state={state}>
        {(view) => (
          <>
            <PageHead
              crumbs={<><Link to={paths.group(group)}>{groupName(view.group)}</Link> / New expense</>}
              title="What did you pay for?"
            />
            <ExpenseForm
              title="Add an expense"
              submitLabel="Save expense"
              me={me}
              members={view.members.map((m) => m.did)}
              people={view.people}
              defaultCurrency={view.items.find((i) => i.current)?.current?.currency ?? 'EUR'}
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
  const [groups, setGroups] = useState<GroupInfo[] | null>(null);
  useEffect(() => {
    api.groups().then((r) => setGroups(r.groups), () => setGroups([]));
  }, []);
  return (
    <div className="narrow stack">
      <PageHead crumbs={<><Link to={paths.home}>Overview</Link> / New expense</>} title="Which group is it for?" />
      {groups === null ? (
        <GroupCardsSkeleton chips={false} />
      ) : groups.length === 0 ? (
        <p className="muted">
          You're in no group yet. <Link to={paths.newGroup}>Start one</Link>.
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
