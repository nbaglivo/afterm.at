import { useEffect, useState } from 'react';
import { type GroupInfo, type Invite, api, go } from './api.ts';
import { CreateGroupForm } from './CreateGroupForm.tsx';
import { groupName } from './names.ts';
import { navigate } from './router.ts';

export function Home() {
  const [groups, setGroups] = useState<GroupInfo[] | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.groups().then((r) => setGroups(r.groups), (e) => setError(e.message));
    api.invites().then((r) => setInvites(r.invites), () => setInvites([]));
  }, []);

  const act = (p: Promise<{ url: string }>) => p.then((r) => go(r.url), (e) => setError(e.message));

  return (
    <>
      {invites.length > 0 && (
        <section>
          <h2>Invites</h2>
          <ul className="list">
            {invites.map((i) => (
              <li key={i.group.did}>
                <div>
                  <strong>{groupName(i.group)}</strong> invited you
                  {i.message && <span className="muted"> — “{i.message}”</span>}
                </div>
                <button onClick={() => act(api.accept(i.group.did, i.uri))}>Accept</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>Your groups</h2>
        {groups === null ? (
          <p className="muted">Loading…</p>
        ) : groups.length === 0 ? (
          <p className="muted">No groups yet.</p>
        ) : (
          <ul className="list">
            {groups.map((g) => (
              <li key={g.did}>
                <a
                  href={`/groups/${encodeURIComponent(g.did)}`}
                  onClick={(e) => (e.preventDefault(), navigate(`/groups/${encodeURIComponent(g.did)}`))}
                >
                  {groupName(g)}
                </a>
                {g.connected === false && <span className="muted">connect to open</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2>New group</h2>
        <CreateGroupForm />
      </section>
      {error && <p className="error">{error}</p>}
    </>
  );
}
