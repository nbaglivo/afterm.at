import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { ApiError, type GroupView, api, go } from './api.ts';
import { Button } from './bits.tsx';
import { createdGroup } from './connect.ts';
import { PageSkeleton } from './Skeleton.tsx';
import { errorText, useT } from './i18n/index.tsx';

export function useGroup(group: string) {
  const [view, setView] = useState<GroupView | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const reload = useCallback(() => {
    api.group(group).then(
      (v) => {
        // It opens, so there is nothing left to finish.
        createdGroup.clear(group);
        setView(v);
        setError(null);
      },
      (e) => setError(e instanceof ApiError ? e : new ApiError(0, { message: String(e) }))
    );
  }, [group]);
  useEffect(reload, [reload]);
  return { view, error, reload };
}

/** Renders the group's page once it loads, or what stands in the way. */
function ConnectButton({ group }: { group: string }) {
  const t = useT();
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
      {t.group.connect}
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
