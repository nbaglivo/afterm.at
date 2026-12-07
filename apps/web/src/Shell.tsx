import { useEffect, useState, type ReactNode } from 'react';
import { type GroupInfo, type Me, api } from './api.ts';
import { HomeIcon, Link, Plus } from './bits.tsx';
import { Footer } from './Flourish.tsx';
import { DOT, initials, pick } from './look.ts';
import { groupName } from './names.ts';
import { type Route, paths } from './router.ts';
import { SideGroupsSkeleton } from './Skeleton.tsx';

type Props = { me: Me; route: Route; onSignOut: () => void; children: ReactNode };

export function Shell({ me, route, onSignOut, children }: Props) {
  const [groups, setGroups] = useState<GroupInfo[] | null>(null);
  useEffect(() => {
    api.groups().then((r) => setGroups(r.groups), () => setGroups([]));
  }, []);
  const current = 'group' in route ? route.group : undefined;
  const people = { [me.did]: me.handle ?? null };

  return (
    <div className="shell">
      <aside className="sidebar">
        <Link to={paths.home} className="brand">
          Afterm<span>.at</span>
          <span className="alpha">alpha</span>
        </Link>
        <Link
          to={paths.addExpense(current)}
          className="btn btn-accent"
          aria-current={route.page === 'addExpense' ? 'page' : undefined}
        >
          <Plus />
          Add expense
        </Link>
        <nav aria-label="Main" className="side-list">
          <Link to={paths.home} className="side-link" aria-current={route.page === 'home' ? 'page' : undefined}>
            <HomeIcon />
            Overview
          </Link>
        </nav>
        <nav aria-label="Groups" className="side-list">
          <span className="eyebrow">Groups</span>
          {groups === null && <SideGroupsSkeleton />}
          {groups?.map((g, i) => (
            <Link
              key={g.did}
              to={paths.group(g.did)}
              className="side-link"
              aria-current={current === g.did ? 'page' : undefined}
            >
              <span className="swatch" style={{ background: pick(DOT, i) }} />
              {groupName(g)}
            </Link>
          ))}
          <Link to={paths.newGroup} className="side-link quiet" aria-current={route.page === 'newGroup' ? 'page' : undefined}>
            + New group
          </Link>
        </nav>
        <div className="me">
          <span className="avatar" style={{ width: 36, height: 36, fontSize: 12, background: DOT[0] }}>
            {initials(me.did, people)}
          </span>
          <span className="me-text">
            <span className="me-name">{me.handle ? `@${me.handle}` : me.did}</span>
            <button className="link" onClick={onSignOut}>
              Sign out
            </button>
          </span>
        </div>
      </aside>
      <div className="content">
        <main>{children}</main>
        <Footer />
      </div>
    </div>
  );
}
