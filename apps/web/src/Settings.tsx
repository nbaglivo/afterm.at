import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { ApiError, type Connection, type Me, api } from './api.ts';
import { Button, Icon, Link, PageHead } from './bits.tsx';
import { ConsentNotice, isConsent } from './Confirm.tsx';
import { AnimationsSwitch } from './Flourish.tsx';
import type { IconName } from './icons.ts';
import { LANGUAGES, type Language, errorText, useI18n } from './i18n/index.tsx';
import { paths } from './router.ts';

/** Each language as it names Afterm.at in itself, whatever the page's language. */
const IN_ITSELF: Record<Language, string> = { en: 'Afterm.at in English', es: 'Afterm.at en español' };

type Props = { me: Me; onSignOut: (keep?: Language) => Promise<unknown> };

/**
 * The language switches at once, then is saved in the person's own repo. A
 * session from before the preferences permission can't save it: the language
 * stays for this visit, and signing in again grants the permission.
 */
export function Settings({ me, onSignOut }: Props) {
  const { t, language, setLanguage } = useI18n();
  const [status, setStatus] = useState<'saved' | 'signInAgain' | { failed: unknown } | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const handle = me.handle ? `@${me.handle}` : me.did;
  // Only the last choice's answer counts, when choices race.
  const latest = useRef(0);

  const choose = (next: Language) => {
    if (next === language) return;
    setLanguage(next);
    setStatus(null);
    const attempt = ++latest.current;
    api.setLanguage(next).then(
      () => attempt === latest.current && setStatus('saved'),
      (err) => {
        if (attempt !== latest.current) return;
        // The PDS refuses a session from before the preferences permission; signing in again grants it.
        const refused = err instanceof ApiError && (err.status === 401 || err.status === 403);
        setStatus(refused ? 'signInAgain' : { failed: err });
      }
    );
  };

  return (
    <div className="narrow stack">
      <PageHead crumbs={t.common.overview} title={t.shell.settings} />
      <section className="card setting-rows">
        <Row
          icon="globe"
          tint="var(--lav)"
          title={
            <>
              <span id="language">{t.language.label}</span> <span className="soon-chip">✦ {t.settings.moreSoon}</span>
            </>
          }
          hint={t.settings.languageHint}
        >
          <LanguageSelect labelledBy="language" value={language} onChange={choose} />
        </Row>
        <Row icon="pizza" tint="var(--neg-bg)" title={t.common.animations} hint={t.settings.animationsHint}>
          <AnimationsSwitch bare />
        </Row>
        <Row icon="cart" tint="var(--lav)" title={t.settings.pastTitle} hint={t.settings.pastHint}>
          <PastExpenses handle={me.handle} />
        </Row>
        <FindGroups />
        <Row
          icon="person"
          tint="var(--pos-bg)"
          title={me.displayName || handle}
          hint={
            <>
              {t.settings.signedInAs} <b className="handle">{handle}</b>. {t.settings.accountHint}
            </>
          }
        >
          <Button
            className="btn btn-soft btn-sm"
            busy={signingOut}
            onClick={() => {
              setSigningOut(true);
              onSignOut().catch(() => setSigningOut(false));
            }}
          >
            <SignOutIcon />
            {t.shell.signOut}
          </Button>
        </Row>
      </section>
      <ConnectedAssistants />
      <p className="muted small-note">
        <Link to={paths.support}>{t.support.title}</Link> · <Link to={paths.privacy}>{t.privacy.title}</Link>
      </p>
      {status === 'saved' && (
        <p className="ok" role="status">
          {t.settings.saved}
        </p>
      )}
      {status !== null && typeof status === 'object' && (
        <p className="error" role="status">
          {errorText(t, status.failed)} {t.settings.visitOnly}
        </p>
      )}
      {status === 'signInAgain' && (
        <div className="card notice" role="status">
          <p>{t.settings.signInAgain}</p>
          <button type="button" className="btn btn-dark btn-md" onClick={() => void onSignOut(language)}>
            {t.settings.signInAgainButton}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The choice to find the person's groups on other hosts. Nothing shows while it
 * loads, or when there is no directory; the switch shows what the server last
 * answered, never the click. Opening Settings never starts a search.
 */
function FindGroups() {
  const { t } = useI18n();
  const [on, setOn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    api.groupSearch().then(
      (r) => alive.current && setOn(r.search === 'unavailable' ? null : r.search === 'on'),
      () => {}
    );
    return () => {
      alive.current = false;
    };
  }, []);

  if (on === null) return null;
  const flip = async () => {
    setSaving(true);
    setError(null);
    try {
      const r = await api.setGroupSearch(!on);
      if (alive.current) setOn(r.search === 'on');
    } catch (err) {
      if (alive.current) setError(err);
    } finally {
      if (alive.current) setSaving(false);
    }
  };
  return (
    <Row
      icon="person"
      tint="var(--lav)"
      title={t.settings.findTitle}
      hint={
        <>
          {t.settings.findHint}
          {error !== null && (
            <span className="error setting-error" role="alert">
              {errorText(t, error)}
            </span>
          )}
        </>
      }
    >
      <button className="switch" role="switch" aria-checked={on} aria-label={t.settings.findTitle} disabled={saving} onClick={() => void flip()}>
        <span className="switch-track" aria-hidden="true">
          <span className="switch-knob" />
        </span>
      </button>
    </Row>
  );
}

/** The assistants the person let in over MCP, each with a button to cut it off at once. */
function ConnectedAssistants() {
  const { t, locale } = useI18n();
  const [list, setList] = useState<Connection[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    api.connections().then(
      (r) => alive.current && setList(r.connections),
      (err) => alive.current && setError(err)
    );
    return () => {
      alive.current = false;
    };
  }, []);

  const disconnect = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      await api.disconnect(id);
      if (alive.current) setList((l) => l && l.filter((c) => c.id !== id));
    } catch (err) {
      if (alive.current) setError(err);
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const date = (iso: string) => new Date(iso).toLocaleDateString(locale, { dateStyle: 'medium' });
  return (
    <section className="card panel stack-xs" aria-labelledby="assistants">
      <h2 id="assistants" className="setting-title">
        {t.settings.assistantsTitle}
      </h2>
      <p className="small-note">
        {t.settings.assistantsHint} <Link to={paths.assistants}>{t.assistants.linkLabel}</Link>
      </p>
      {list && list.length === 0 && <p className="small-note">{t.settings.assistantsEmpty}</p>}
      {list && list.length > 0 && (
        <ul className="stack-xs">
          {list.map((c) => (
            <li key={c.id} className="setting-row">
              <div className="setting-words">
                <b>{t.settings.assistantName(c.name, c.domain)}</b>
                <p className="small-note">{t.settings.assistantDates(date(c.createdAt), c.lastUsedAt ? date(c.lastUsedAt) : null)}</p>
              </div>
              <Button className="btn btn-soft btn-sm" busy={busy === c.id} onClick={() => void disconnect(c.id)}>
                {t.settings.disconnect}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error !== null && <p className="error">{errorText(t, error)}</p>}
    </section>
  );
}

type Past = { added: number; failed: number; remaining: number | null; running: boolean; finished: boolean; stuck: boolean; error: unknown };

/** Adds past expenses to the personal history in batches, until none is left or a batch gets through no row. */
function PastExpenses({ handle }: { handle?: string }) {
  const { t } = useI18n();
  const [past, setPast] = useState<Past>({ added: 0, failed: 0, remaining: null, running: false, finished: false, stuck: false, error: null });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    api.pastHistory().then(
      (r) => alive.current && setPast((p) => ({ ...p, remaining: r.remaining })),
      () => {}
    );
    return () => {
      alive.current = false;
    };
  }, []);

  const run = async () => {
    setPast((p) => ({ ...p, running: true, finished: false, stuck: false, error: null }));
    let added = 0;
    let failed = 0;
    let stuck = false;
    try {
      while (alive.current) {
        const r = await api.pastHistoryBatch();
        if (!alive.current) return;
        added += r.written;
        // Rows the PDS refused stay in remaining but aren't tried again this time.
        failed += r.failed;
        setPast((p) => ({ ...p, added, failed, remaining: r.remaining }));
        // Rows of groups the person has left or not connected never go away: a batch that gets through none ends it.
        // A batch that only dropped rows (expenses changed since) still made progress.
        if (r.remaining === 0) break;
        if (r.processed === 0) {
          stuck = true;
          break;
        }
      }
      if (alive.current) setPast((p) => ({ ...p, running: false, finished: true, stuck }));
    } catch (error) {
      if (alive.current) setPast((p) => ({ ...p, running: false, error }));
    }
  };

  const left = past.remaining ?? 0;
  return (
    <div className="stack-xs">
      <Button className="btn btn-soft btn-sm" busy={past.running} disabled={past.remaining === 0} onClick={() => void run()}>
        {t.settings.pastButton}
      </Button>
      {past.running && (
        <p className="small-note" role="status">
          {t.settings.pastRunning(past.added, left)}
        </p>
      )}
      {past.finished && (
        <p className="ok" role="status">
          {t.settings.pastDone(past.added)}
          {past.stuck && left > 0 && ` ${past.failed > 0 ? t.settings.pastFailed(past.failed) : t.settings.pastSkipped(left)}`}
        </p>
      )}
      {isConsent(past.error) ? <ConsentNotice handle={handle} /> : past.error !== null && <p className="error">{errorText(t, past.error)}</p>}
    </div>
  );
}

export function Row({ icon, tint, title, hint, children }: { icon: IconName; tint: string; title: ReactNode; hint: ReactNode; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-text">
        <span className="setting-icon" style={{ background: tint }}>
          <Icon name={icon} />
        </span>
        <div className="setting-words">
          <h2 className="setting-title">{title}</h2>
          <p className="small-note">{hint}</p>
        </div>
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

/**
 * The language dropdown: a button that opens a listbox. Arrow keys, Home and
 * End move through it, Enter or Space picks, Escape and Tab close it.
 */
function LanguageSelect({ labelledBy, value, onChange }: { labelledBy: string; value: Language; onChange: (l: Language) => void }) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(value);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    list.current?.focus();
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const show = () => {
    setActive(value);
    setOpen(true);
  };
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const pick = (l: Language) => {
    onChange(l);
    close(true);
  };
  const move = (by: number) => {
    const i = LANGUAGES.indexOf(active);
    setActive(LANGUAGES[(i + by + LANGUAGES.length) % LANGUAGES.length]!);
  };

  const onTriggerKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      show();
    }
  };
  const onListKey = (e: KeyboardEvent) => {
    const keys: Record<string, () => void> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      Home: () => setActive(LANGUAGES[0]!),
      End: () => setActive(LANGUAGES[LANGUAGES.length - 1]!),
      Enter: () => pick(active),
      ' ': () => pick(active),
      Escape: () => close(true)
    };
    if (e.key === 'Tab') return close(false);
    const action = keys[e.key];
    if (!action) return;
    e.preventDefault();
    action();
  };

  return (
    <div className="dd" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="dd-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-labelledby={`${labelledBy} ${id}-value`}
        onClick={() => (open ? close(false) : show())}
        onKeyDown={onTriggerKey}
      >
        <span className="dd-code" aria-hidden="true">
          {value}
        </span>
        <span id={`${id}-value`} className="dd-name" lang={value}>
          {t.language[value]}
        </span>
        <Chevron />
      </button>
      {open && (
        <ul
          ref={list}
          id={`${id}-list`}
          className="dd-menu"
          role="listbox"
          tabIndex={-1}
          aria-labelledby={labelledBy}
          aria-activedescendant={`${id}-${active}`}
          onKeyDown={onListKey}
        >
          {LANGUAGES.map((l) => (
            <li
              key={l}
              id={`${id}-${l}`}
              role="option"
              lang={l}
              aria-selected={l === value}
              className={l === active ? 'dd-opt active' : 'dd-opt'}
              onPointerMove={() => setActive(l)}
              onClick={() => pick(l)}
            >
              <span className="dd-code" aria-hidden="true">
                {l}
              </span>
              <span className="dd-opt-text">
                <span className="dd-opt-name">{t.language[l]}</span>
                <span className="dd-opt-sub">{IN_ITSELF[l]}</span>
              </span>
              {l === value && <Tick />}
            </li>
          ))}
          <li className="dd-soon" role="presentation">
            <span className="dd-code" aria-hidden="true">
              ✦
            </span>
            <span>
              <b>{t.settings.moreComing}</b>
              {t.settings.moreComingNote}
            </span>
          </li>
        </ul>
      )}
    </div>
  );
}

const Chevron = () => (
  <svg className="dd-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 9l6 6 6-6" />
  </svg>
);

const Tick = () => (
  <svg className="dd-tick" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

const SignOutIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10" />
  </svg>
);
