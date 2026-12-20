import { type ButtonHTMLAttributes, type CSSProperties, type ComponentPropsWithRef, Fragment, type ReactNode, createContext, useContext, useState } from 'react';
import { type IconName, iconParts } from './icons.ts';
import { DOT, initials, pick } from './look.ts';
import { navigate } from './router.ts';

/** Set on pages without the app around them (StaticPage.tsx), where a link loads its page. */
export const PlainLinks = createContext(false);

/** An in-app link: a real href, navigated without a reload. */
export function Link({ to, ...rest }: { to: string } & ComponentPropsWithRef<'a'>) {
  const plain = useContext(PlainLinks);
  return (
    <a
      href={to}
      {...rest}
      onClick={(e) => {
        rest.onClick?.(e);
        if (plain || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
    />
  );
}

/** `text` with the host name in it wrapping only after its dots, never inside a label. */
export function HostName({ text, host }: { text: string; host: string }) {
  const at = host ? text.indexOf(host) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      {host.split('.').map((label, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <>
              .<wbr />
            </>
          )}
          {label}
        </Fragment>
      ))}
      {text.slice(at + host.length)}
    </>
  );
}

/**
 * A button that can show it is working. While busy its label rolls away and a spinner rolls in,
 * but the label keeps its place, so the button never changes size.
 */
export function Button({ busy, disabled, children, ...rest }: { busy?: boolean } & ComponentPropsWithRef<'button'>) {
  return (
    <button {...rest} disabled={disabled || busy} aria-busy={busy || undefined}>
      <span className="btn-face">{children}</span>
      <span className="btn-loader" aria-hidden="true">
        <span className="spinner" />
      </span>
    </button>
  );
}

/** Unfolds its content: rows from 0fr to 1fr, the content fading in a little after. */
export function Fold({ id, open, children }: { id?: string; open: boolean; children: ReactNode }) {
  return (
    <div id={id} className={open ? 'fold in' : 'fold'} inert={!open}>
      <div>
        <div className="fold-fade">{children}</div>
      </div>
    </div>
  );
}

export function Avatar({
  did,
  people,
  index,
  size = 32,
  ring,
  src
}: {
  did: string;
  people: Record<string, string | null>;
  index: number;
  size?: number;
  ring?: string;
  /** A profile picture; the initials show when there is none or it fails to load. */
  src?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const picture = src && failed !== src ? src : null;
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
      {picture ? <img src={picture} alt="" onError={() => setFailed(picture)} /> : initials(did, people)}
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

/** A cog, for settings. */
export const GearIcon = () => (
  <svg className="gear" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <circle cx="12" cy="12" r="3" />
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

/** A bin, drawn in fine lines like the expense icons. */
export const TrashIcon = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v5M14 11v5" />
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

/** A fine-line icon from icons.ts, in its tone. */
export function Icon({ name }: { name: IconName }) {
  const { stroke, tint, body } = iconParts(name);
  return (
    <svg
      className="ic"
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{ '--c': stroke, '--tint': tint } as CSSProperties}
      dangerouslySetInnerHTML={{ __html: body }}
    />
  );
}
