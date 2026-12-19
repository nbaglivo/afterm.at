import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { ApiError, type GroupInfo, type GroupLookup, api, go } from './api.ts';
import { Avatar, Button, Link } from './bits.tsx';
import { CreateGroupForm } from './CreateGroupForm.tsx';
import { groupName } from './names.ts';
import { paths } from './router.ts';
import { type RedirectError, errorText, useT } from './i18n/index.tsx';

const WAIT_MS = 400;
const MIN_LENGTH = 3;

const CONNECTING = 'afterm.connecting';

/**
 * The group this tab sent to its host's sign-in, so Home only tells the outcome of a sign-in it
 * started: a crafted link can't make it name another host. Read without clearing, then cleared.
 */
export const connecting = {
  get(): string | null {
    try {
      return sessionStorage.getItem(CONNECTING);
    } catch {
      return null;
    }
  },
  set(group: string) {
    try {
      sessionStorage.setItem(CONNECTING, group);
    } catch {
      // No storage: Home tells the outcome in a plain banner.
    }
  },
  clear() {
    try {
      sessionStorage.removeItem(CONNECTING);
    } catch {
      // Nothing kept.
    }
  }
};

type Kind = 'create' | 'connect';
/** How Home opens the tiles after a redirect: the connect tile, with what went wrong for which group. */
export type TilesInitial = { open: 'connect'; error?: RedirectError; group?: string };

/** Two tiles side by side: start a new group, or connect one. Opening one folds the other away. */
export function GroupTiles({ groups, initial }: { groups: GroupInfo[]; initial?: TilesInitial }) {
  const t = useT();
  const [open, setOpen] = useState<Kind | null>(initial?.open ?? null);
  const toggle = (kind: Kind) => setOpen((o) => (o === kind ? null : kind));
  return (
    <div className="tiles-row">
      <Tile label={t.tiles.start} tone="var(--pink)" open={open === 'create'} gone={open === 'connect'} onToggle={() => toggle('create')}>
        <CreateGroupForm className="add-form" />
      </Tile>
      <Tile label={t.tiles.connect} hint={t.tiles.connectHint} tone="var(--lav)" open={open === 'connect'} gone={open === 'create'} onToggle={() => toggle('connect')}>
        <ConnectGroup groups={groups} initial={initial} />
      </Tile>
    </div>
  );
}

function Tile({
  label,
  hint,
  tone,
  open,
  gone,
  onToggle,
  children
}: {
  label: string;
  hint?: string;
  tone: string;
  open: boolean;
  gone: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const id = useId();
  // The body mounts the first time the tile opens, then stays, so it can fold away.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  return (
    <div className={gone ? 'add-slot gone' : 'add-slot'} inert={gone}>
      <div className={open ? 'add-tile open' : 'add-tile'}>
        <button
          type="button"
          className="add-head"
          aria-expanded={open}
          aria-controls={id}
          aria-labelledby={`${id}-label`}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onClick={onToggle}
        >
          <span className="add-ic" style={{ background: tone }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </span>
          <span className="add-label">
            <strong id={`${id}-label`}>{label}</strong>
            {hint && (
              <span id={`${id}-hint`} className="add-hint">
                {hint}
              </span>
            )}
          </span>
        </button>
        <Fold id={id} open={open}>
          <div className="add-body">{mounted && children}</div>
        </Fold>
      </div>
    </div>
  );
}

/** Unfolds its content: rows from 0fr to 1fr, the content fading in a little after. */
function Fold({ id, open, children }: { id?: string; open: boolean; children: ReactNode }) {
  return (
    <div id={id} className={open ? 'fold in' : 'fold'} inert={!open}>
      <div>
        <div className="fold-fade">{children}</div>
      </div>
    </div>
  );
}

/**
 * Sends the browser to a group's host to sign in, and back to Home after. `busy` is the group on its way;
 * it stays set once the browser is leaving, until the page is shown again from the page cache (Back).
 */
export function useConnect(): {
  busy: string | null;
  error: unknown;
  connect: (group: string) => void;
  clearError: () => void;
} {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  // Set on every mount, so it also holds when StrictMode runs the effect twice.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(null);
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);
  const connect = (group: string) => {
    setBusy(group);
    setError(null);
    connecting.set(group);
    api.connect(group, 'home').then(
      (r) => go(r.url),
      (e) => {
        if (!mounted.current) return;
        setError(e);
        setBusy(null);
      }
    );
  };
  return { busy, error, connect, clearError: () => setError(null) };
}

/** A group's row while it is looked for. */
export function PreviewSkeleton({ label }: { label: string }) {
  return (
    <div className="group-preview-skeleton">
      <span className="visually-hidden">{label}</span>
      <span className="sk sk-avatar" aria-hidden="true" />
      <span className="sk-lines" aria-hidden="true">
        <span className="sk sk-line" />
        <span className="sk sk-line short" />
      </span>
    </div>
  );
}

type Redirect = { error: 'NotAMember' | 'GroupSignIn'; group: string; ready: boolean };

function ConnectGroup({ groups, initial }: { groups: GroupInfo[]; initial?: TilesInitial }) {
  const t = useT();
  const [input, setInput] = useState('');
  const [found, setFound] = useState<GroupLookup | null>(null);
  // The last preview, kept while it folds away.
  const [shown, setShown] = useState<GroupLookup | null>(null);
  const [problem, setProblem] = useState<{ error: unknown; input: string } | null>(null);
  const [looking, setLooking] = useState(false);
  const [redirect, setRedirect] = useState<Redirect | null>(() =>
    (initial?.error === 'NotAMember' || initial?.error === 'GroupSignIn') && initial.group
      ? { error: initial.error, group: initial.group, ready: false }
      : null
  );
  const { busy: connectingTo, error: connectError, connect, clearError } = useConnect();
  const busy = connectingTo !== null;
  const [homeDomain, setHomeDomain] = useState('');
  // Only the latest lookup's answer counts.
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = (g: GroupLookup | null) => {
    setFound(g);
    if (g) setShown(g);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    api.host().then((r) => setHomeDomain(r.handleDomain.replace(/^\./, '')), () => setHomeDomain(''));
  }, []);

  // After a redirect, the group is looked up by its DID to name it and fill the preview.
  const redirectGroup = redirect?.group;
  useEffect(() => {
    if (!redirectGroup) return;
    const n = ++seq.current;
    const ready = () => setRedirect((r) => r && { ...r, ready: true });
    api.lookupGroup(redirectGroup).then(
      (g) => {
        if (n !== seq.current) return;
        show(g);
        setInput((v) => v || g.handle || g.did);
        ready();
      },
      () => {
        if (n === seq.current) ready();
      }
    );
  }, [redirectGroup]);

  const change = (value: string) => {
    setInput(value);
    setRedirect(null);
    clearError();
    setProblem(null);
    setLooking(false);
    show(null);
    clearTimeout(timer.current);
    const n = ++seq.current;
    const q = value.trim();
    if (q.length < MIN_LENGTH) return;
    timer.current = setTimeout(() => {
      setLooking(true);
      api.lookupGroup(q).then(
        (g) => {
          if (n !== seq.current) return;
          setLooking(false);
          show(g);
        },
        (error) => {
          if (n !== seq.current) return;
          setLooking(false);
          setProblem({ error, input: q });
        }
      );
    }, WAIT_MS);
  };

  const nameOf = (did: string) => {
    const known = found?.did === did ? found : groups.find((g) => g.did === did);
    return known ? groupName(known) : did;
  };

  return (
    <>
      {homeDomain && <p className="small-note">{t.tiles.automatic(homeDomain)}</p>}
      <label className="field">
        <span className="field-label">{t.tiles.input}</span>
        <input
          className="input"
          value={input}
          onChange={(e) => change(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
      </label>
      {/* Read out as it changes: the lookup, the preview and what went wrong. */}
      <div className="add-live" aria-live="polite">
        {looking && <PreviewSkeleton label={t.tiles.looking} />}
        <Fold open={found !== null}>
          {shown && <Preview group={shown} busy={busy} offerConnect={!redirect} onConnect={() => connect(shown.did)} />}
        </Fold>
        {problem && (
          <p className="error">
            {problem.error instanceof ApiError && problem.error.error === 'GroupNotFound'
              ? t.tiles.noGroup(problem.input)
              : errorText(t, problem.error)}
          </p>
        )}
        {redirect?.ready && redirect.error === 'NotAMember' && <p className="error">{t.tiles.notMember(nameOf(redirect.group))}</p>}
        {redirect?.ready && redirect.error === 'GroupSignIn' && (
          <div className="add-retry">
            <p className="error">
              {found?.did === redirect.group ? t.tiles.unfinished(found.host, groupName(found)) : t.errors.GroupSignIn}
            </p>
            <Button type="button" className="btn btn-dark btn-sm" busy={busy} onClick={() => connect(redirect.group)}>
              {t.tiles.tryAgain}
            </Button>
          </div>
        )}
        {connectError !== null && <p className="error">{errorText(t, connectError)}</p>}
      </div>
      <p className="small-note">{t.tiles.footnote}</p>
    </>
  );
}

function Preview({
  group,
  busy,
  offerConnect,
  onConnect
}: {
  group: GroupLookup;
  busy: boolean;
  offerConnect: boolean;
  onConnect: () => void;
}) {
  const t = useT();
  return (
    <div className="group-preview">
      <Avatar did={group.did} people={{ [group.did]: group.handle ?? null }} index={2} size={40} src={group.avatar} />
      <span className="group-preview-text">
        <strong>{groupName(group)}</strong>
        <span className="small-note">{t.tiles.on(group.host)}</span>
        {group.connected && <span className="small-note">{t.tiles.alreadyIn}</span>}
        {!group.isGroup && <span className="small-note">{t.tiles.notAGroup}</span>}
      </span>
      {group.connected ? (
        <Link to={paths.group(group.did)} className="btn btn-dark">
          {t.tiles.open}
        </Link>
      ) : (
        offerConnect && (
          <Button type="button" className="btn btn-dark" busy={busy} onClick={onConnect}>
            {t.tiles.connectButton}
          </Button>
        )
      )}
    </div>
  );
}
