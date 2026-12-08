import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { ApiError, type GroupView, api, go } from './api.ts';
import { Button } from './bits.tsx';
import { PageSkeleton } from './Skeleton.tsx';

export function useGroup(group: string) {
  const [view, setView] = useState<GroupView | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const reload = useCallback(() => {
    api.group(group).then(
      (v) => (setView(v), setError(null)),
      (e) => setError(e instanceof ApiError ? e : new ApiError(0, { message: String(e) }))
    );
  }, [group]);
  useEffect(reload, [reload]);
  return { view, error, reload };
}

/** Renders the group's page once it loads, or what stands in the way. */
function ConnectButton({ group }: { group: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      className="btn btn-dark"
      busy={busy}
      onClick={() => {
        setBusy(true);
        api.connect(group).then((r) => go(r.url), () => setBusy(false));
      }}
    >
      Connect
    </Button>
  );
}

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
  const { view, error } = state;
  if (error?.error === 'NotConnected')
    return (
      <section className="card card-pink notice">
        <h1 className="display small">Connect this group</h1>
        <p>Connect this group to Afterm.at to see its ledger. The group host asks you to approve it.</p>
        <ConnectButton group={group} />
      </section>
    );
  if (error?.error === 'NotAMember')
    return <p className="card notice error">You are not a member of this group.</p>;
  if (error) return <p className="card notice error">{error.message}</p>;
  if (!view) return <>{skeleton}</>;
  return <>{children(view)}</>;
}
