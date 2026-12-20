import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type GroupView, api } from './api.ts';
import { useApprovals } from './approvals.tsx';
import { ApprovalStatus, useKeptFocus } from './ApprovalStatus.tsx';
import { Button } from './bits.tsx';
import { createdGroup as createdBefore } from './connect.ts';
import { createdGroup } from './created-group.ts';
import { PageSkeleton } from './Skeleton.tsx';
import { errorText, useT } from './i18n/index.tsx';

export function useGroup(group: string) {
  const [view, setView] = useState<GroupView | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const reload = useCallback(() => {
    api.group(group).then(
      (v) => {
        // It opens, so there is nothing left to finish, unless its setup isn't done, which only the new tab can tell.
        createdBefore.clear(group);
        if (!createdGroup.find(group)?.unready) createdGroup.clear(group);
        setView(v);
        setError(null);
      },
      (e) => setError(e instanceof ApiError ? e : new ApiError(0, { message: String(e) }))
    );
  }, [group]);
  useEffect(reload, [reload]);
  // Loads again once it is connected here.
  const connected = useApprovals().of(group)?.kind === 'connected';
  const was = useRef(connected);
  useEffect(() => {
    if (connected && !was.current) reload();
    was.current = connected;
  }, [connected, reload]);
  return { view, error, reload };
}

/** Connects the group in a new tab, and tells how that goes in place. */
function ConnectButton({ group }: { group: string }) {
  const t = useT();
  const { of, connect } = useApprovals();
  const approval = of(group)?.kind;
  const keep = useKeptFocus<HTMLDivElement>(approval);
  return (
    <div {...keep} tabIndex={-1} className="approval-place" aria-live="polite">
      {/* Connected before, yet not now: its session was lost since. */}
      {(!approval || approval === 'connected') && (
        // In the press itself, or the browser blocks the new tab.
        <Button className="btn btn-dark" onClick={() => connect(group)}>
          {t.group.connect}
        </Button>
      )}
      <ApprovalStatus group={{ did: group }} />
    </div>
  );
}

/** Renders the group's page once it loads, or what stands in the way. */
export function GroupGate({
  group,
  state,
  skeleton = <PageSkeleton />,
  children
}: {
  group: string;
  state: ReturnType<typeof useGroup>;
  skeleton?: ReactNode;
  children: (view: GroupView) => ReactNode;
}) {
  const t = useT();
  const { view, error } = state;
  if (error?.error === 'NotConnected')
    return (
      <section className="card card-pink notice">
        <h1 className="display small">{t.group.connectTitle}</h1>
        <p>{t.group.connectText}</p>
        <ConnectButton group={group} />
      </section>
    );
  if (error) return <p className="card notice error">{errorText(t, error)}</p>;
  if (!view) return <>{skeleton}</>;
  return <>{children(view)}</>;
}
