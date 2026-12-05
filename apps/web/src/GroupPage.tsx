import { useCallback, useEffect, useState } from 'react';
import { ApiError, type GroupView, api, go } from './api.ts';
import { InviteForm } from './InviteForm.tsx';
import { groupName, nameOf } from './names.ts';

export function GroupPage({ group }: { group: string; me: string }) {
  const [view, setView] = useState<GroupView | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const load = useCallback(() => {
    api.group(group).then(
      (v) => (setView(v), setError(null)),
      (e) => setError(e instanceof ApiError ? e : new ApiError(0, { message: String(e) }))
    );
  }, [group]);
  useEffect(load, [load]);

  if (error?.error === 'NotConnected')
    return (
      <section>
        <p>Connect this group to Afterm.at to see its ledger. The group host asks you to approve it.</p>
        <button onClick={() => api.connect(group).then((r) => go(r.url))}>Connect</button>
      </section>
    );
  if (error?.error === 'NotAMember') return <p className="error">You are not a member of this group.</p>;
  if (error) return <p className="error">{error.message}</p>;
  if (!view) return <p className="muted">Loading…</p>;

  return (
    <>
      <h1>{groupName(view.group)}</h1>
      <section>
        <h2>Members</h2>
        <ul className="chips">
          {view.members.map((m) => (
            <li key={m.did}>
              {nameOf(m.did, view.people)}
              {m.roles.includes('admin') && <span className="muted"> (admin)</span>}
            </li>
          ))}
        </ul>
        {view.me.isAdmin && <InviteForm group={group} />}
      </section>
    </>
  );
}
