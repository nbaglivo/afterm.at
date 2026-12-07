import { useEffect, useRef, useState, type ReactNode } from 'react';
import { type GroupInfo, type Me, api } from './api.ts';
import { HomeIcon, Link, Plus } from './bits.tsx';
import { AnimationsSwitch } from './Flourish.tsx';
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
        <SideScroll>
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
        </SideScroll>
        <div className="side-foot">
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
          <AnimationsSwitch />
        </div>
      </aside>
      <div className="content">
        <main>{children}</main>
      </div>
    </div>
  );
}

/** The sidebar's lists: on wide screens they scroll between the pinned top and the account, fading where more is hidden. */
function SideScroll({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ top: false, bottom: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () =>
      setFade({ top: el.scrollTop > 2, bottom: el.scrollTop + el.clientHeight < el.scrollHeight - 2 });
    update();
    el.addEventListener('scroll', update, { passive: true });
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    sizes?.observe(el);
    for (const child of el.children) sizes?.observe(child);
    return () => {
      el.removeEventListener('scroll', update);
      sizes?.disconnect();
    };
  }, []);
  const className = ['side-scroll', fade.top && 'fade-top', fade.bottom && 'fade-bottom'].filter(Boolean).join(' ');
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
