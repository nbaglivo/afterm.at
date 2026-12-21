import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { type GroupInfo, type Me, api } from './api.ts';
import { Avatar, Button, GearIcon, HomeIcon, Link, LogoMark, MenuIcon, PanelIcon, Plus } from './bits.tsx';
import { AnimationsSwitch } from './Flourish.tsx';
import { DOT, pick } from './look.ts';
import { groupName } from './names.ts';
import { type Route, paths } from './router.ts';
import { SideGroupsSkeleton } from './Skeleton.tsx';
import { Wordmark } from './Wordmark.tsx';
import { useT } from './i18n/index.tsx';

type Props = { me: Me; route: Route; onSignOut: () => Promise<unknown>; children: ReactNode };

export function Shell({ me, route, onSignOut, children }: Props) {
  const t = useT();
  const [groups, setGroups] = useState<GroupInfo[] | null>(null);
  useEffect(() => {
    api.groups().then((r) => setGroups(r.groups), () => setGroups([]));
  }, []);
  const current = 'group' in route ? route.group : undefined;
  const people = { [me.did]: me.handle ?? null };
  const [open, setOpen] = useSidebar(route);
  const [signingOut, setSigningOut] = useState(false);
  const isNarrow = useNarrow();
  const markRef = useRef<HTMLAnchorElement>(null);

  return (
    <div className="shell">
      <aside className={open ? 'sidebar' : 'sidebar collapsed'}>
        <div className="side-head">
          <Link to={paths.home} className="brand">
            <Wordmark melted={!open && !isNarrow} target={() => markRef.current?.querySelector('svg') ?? null} />
            <span className="alpha">alpha</span>
          </Link>
          <Link ref={markRef} to={paths.home} className="brand-mark" title="Afterm.at" aria-label="Afterm.at">
            <LogoMark />
          </Link>
          <button
            className="side-toggle"
            aria-expanded={open}
            aria-controls="side-body"
            aria-label={open ? t.shell.collapse : t.shell.expand}
            title={open ? t.shell.collapse : t.shell.expand}
            onClick={() => setOpen(!open)}
          >
            <span className="when-rail">
              <PanelIcon />
            </span>
            <span className="when-bar">
              <MenuIcon />
            </span>
          </button>
        </div>
        <div id="side-body" className="side-body">
          <div className="side-inner">
            <Link
              to={paths.addExpense(current)}
              className="btn btn-accent"
              title={t.common.addExpense}
              aria-current={route.page === 'addExpense' ? 'page' : undefined}
            >
              <Plus />
              <span className="label">{t.common.addExpense}</span>
            </Link>
            <SideScroll>
              <nav aria-label={t.shell.main} className="side-list">
                <Link
                  to={paths.home}
                  className="side-link"
                  title={t.common.overview}
                  aria-current={route.page === 'home' ? 'page' : undefined}
                >
                  <HomeIcon />
                  <span className="label">{t.common.overview}</span>
                </Link>
              </nav>
              <nav aria-label={t.common.groups} className="side-list">
                <span className="eyebrow">{t.common.groups}</span>
                {groups === null && <SideGroupsSkeleton />}
                {groups?.map((g, i) => (
                  <Link
                    key={g.did}
                    to={paths.group(g.did)}
                    className="side-link"
                    title={groupName(g)}
                    aria-current={current === g.did ? 'page' : undefined}
                  >
                    <span className="swatch" style={{ background: pick(DOT, i) }} />
                    <span className="label">{groupName(g)}</span>
                  </Link>
                ))}
                <Link
                  to={paths.groups}
                  className="side-link quiet"
                  title={t.manage.title}
                  aria-current={route.page === 'groups' || route.page === 'newGroup' ? 'page' : undefined}
                >
                  <span className="side-plus" aria-hidden="true">+</span>
                  <span className="label">{t.manage.title}</span>
                </Link>
              </nav>
            </SideScroll>
            <div className="side-foot">
              <div className="me">
                <Avatar did={me.did} people={people} index={0} size={36} src={me.avatar} />
                <span className="me-text">
                  <span className="me-name" title={me.displayName && me.handle ? `@${me.handle}` : undefined}>
                    {me.displayName || (me.handle ? `@${me.handle}` : me.did)}
                  </span>
                  <Button
                    className="link"
                    busy={signingOut}
                    onClick={() => {
                      setSigningOut(true);
                      onSignOut().catch(() => setSigningOut(false));
                    }}
                  >
                    {t.shell.signOut}
                  </Button>
                </span>
                <Link
                  to={paths.settings}
                  className="side-icon"
                  title={t.shell.settings}
                  aria-label={t.shell.settings}
                  aria-current={route.page === 'settings' ? 'page' : undefined}
                >
                  <GearIcon />
                </Link>
              </div>
              <AnimationsSwitch />
            </div>
          </div>
        </div>
      </aside>
      <div className="content">
        <main>{children}</main>
      </div>
    </div>
  );
}

/** Below this width the sidebar sits above the content: the shell's wrap point plus its padding. */
const NARROW = '(max-width: 847px)';
const KEY = 'afterm.sidebar';
const narrow = () => typeof matchMedia === 'function' && matchMedia(NARROW).matches;

function storedOpen(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'collapsed';
  } catch {
    return true;
  }
}

function subscribeNarrow(onChange: () => void) {
  if (typeof matchMedia !== 'function') return () => {};
  const query = matchMedia(NARROW);
  query.addEventListener?.('change', onChange);
  return () => query.removeEventListener?.('change', onChange);
}

/** Whether the sidebar sits above the content, following the window as it resizes. */
const useNarrow = () => useSyncExternalStore(subscribeNarrow, narrow, () => false);

/** How the sidebar first shows: collapsed on narrow screens (as the boot frame shows it), otherwise as last left. */
const sidebarStartsOpen = () => !narrow() && storedOpen();

/**
 * Whether the sidebar is open. On narrow screens it starts collapsed and folds
 * back after each navigation; on wide screens the choice is remembered.
 */
function useSidebar(route: Route): [boolean, (open: boolean) => void] {
  const [open, setOpenState] = useState(sidebarStartsOpen);
  // Folds on a change of route, not on mount: an effect there could undo a click made before it ran.
  const where = JSON.stringify(route);
  const [seen, setSeen] = useState(where);
  if (seen !== where) {
    setSeen(where);
    if (narrow()) setOpenState(false);
  }
  const setOpen = (next: boolean) => {
    setOpenState(next);
    if (narrow()) return;
    try {
      localStorage.setItem(KEY, next ? 'open' : 'collapsed');
    } catch {
      // No storage: the choice lasts until the page closes.
    }
  };
  return [open, setOpen];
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
