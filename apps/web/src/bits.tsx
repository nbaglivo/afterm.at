import type { ButtonHTMLAttributes, ComponentPropsWithRef, ReactNode } from 'react';
import { DOT, initials, pick } from './look.ts';
import { navigate } from './router.ts';

/** An in-app link: a real href, navigated without a reload. */
export function Link({ to, ...rest }: { to: string } & ComponentPropsWithRef<'a'>) {
  return (
    <a
      href={to}
      {...rest}
      onClick={(e) => {
        rest.onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
    />
  );
}

/**
 * A button that can show it is working. While busy its label rolls away and a spinner rolls in,
 * but the label keeps its place, so the button never changes size.
 */
export function Button({ busy, disabled, children, ...rest }: { busy?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} disabled={disabled || busy} aria-busy={busy || undefined}>
      <span className="btn-face">{children}</span>
      <span className="btn-loader" aria-hidden="true">
        <span className="spinner" />
      </span>
    </button>
  );
}

export function Avatar({
  did,
  people,
  index,
  size = 32,
  ring
}: {
  did: string;
  people: Record<string, string | null>;
  index: number;
  size?: number;
  ring?: string;
}) {
  return (
    <span
      className="avatar"
      title={people[did] ? `@${people[did]}` : did}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.33),
        background: pick(DOT, index),
        ...(ring ? { border: `${size > 48 ? 3 : 2}px solid ${ring}` } : {})
      }}
    >
      {initials(did, people)}
    </span>
  );
}

export const Plus = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const Arrow = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M7 17 17 7M8 7h9v9" />
  </svg>
);

export const HomeIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 11 12 4l9 7v9H3z" />
  </svg>
);

export const GearIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
  </svg>
);

export const PanelIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="4" />
    <path d="M9.5 4v16" />
  </svg>
);

/** A menu: three lines that cross into a close mark when the menu is open (see .side-toggle styles). */
export const MenuIcon = () => (
  <svg className="menu-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <path className="m1" d="M4 7h16" />
    <path className="m2" d="M4 12h16" />
    <path className="m3" d="M4 17h16" />
  </svg>
);

/** The app's mark: two overlapping circles, as in the favicon. */
export const LogoMark = () => (
  <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="12" cy="16" r="8.5" fill="#FFC7DA" />
    <circle cx="20" cy="16" r="8.5" fill="#BDE9D9" />
    <path d="M16 8.6a8.5 8.5 0 0 1 0 14.8 8.5 8.5 0 0 1 0-14.8z" fill="#2A2438" />
  </svg>
);

export const Info = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ flex: 'none', marginTop: 2 }}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v6M12 7.5v.01" />
  </svg>
);

/** A page title with its breadcrumb above it. */
export function PageHead({ crumbs, title }: { crumbs: ReactNode; title: string }) {
  return (
    <div className="page-head">
      <span className="crumbs">{crumbs}</span>
      <h1 className="display">{title}</h1>
    </div>
  );
}
