import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import { type FoundGroup, api } from './api.ts';
import { Avatar, Button } from './bits.tsx';
import { PreviewSkeleton, useConnect } from './GroupTiles.tsx';
import { groupName } from './names.ts';
import { errorText, useT } from './i18n/index.tsx';

type View =
  | { kind: 'hidden' }
  | { kind: 'offer'; saving: 'yes' | 'no' | null; error: unknown }
  | { kind: 'searching' }
  | { kind: 'results'; groups: FoundGroup[]; incomplete: boolean }
  | { kind: 'failed'; error: unknown };

/** How many groups show before the person asks for the rest. */
const FIRST = 5;
const HIDDEN: View = { kind: 'hidden' };

/**
 * A person's groups on other hosts: the offer to look for them, then what was found. Hosts are only
 * asked once the search is known to be on. Takes no room when there is nothing to say. `heading` takes the
 * focus when the section goes away because of a button pressed in it.
 */
export function FoundGroups({ heading }: { heading: RefObject<HTMLHeadingElement | null> }) {
  const t = useT();
  const id = useId();
  const [view, setView] = useState<View>(HIDDEN);
  // Whether the person said yes on this visit: only then are an empty result, a failure and
  // hosts that didn't answer told on their own.
  const [asked, setAsked] = useState(false);
  const [all, setAll] = useState(false);
  const firstHidden = useRef<HTMLLIElement>(null);
  const { busy, error: connectError, connect } = useConnect();
  const title = useRef<HTMLHeadingElement>(null);
  const pressed = useRef(false);
  // Changes when the section goes away, so answers that arrive later are dropped.
  const visit = useRef(0);

  const find = (justAsked: boolean) => {
    const n = visit.current;
    setView({ kind: 'searching' });
    api.foundGroups().then(
      ({ search, groups, incomplete }) => {
        if (n !== visit.current) return;
        // Some host may always fail: alone, that is no news on a later visit.
        const tell = groups.length > 0 || justAsked;
        setView(search === 'on' && tell ? { kind: 'results', groups, incomplete } : HIDDEN);
      },
      (error) => {
        if (n === visit.current) setView(justAsked ? { kind: 'failed', error } : HIDDEN);
      }
    );
  };

  useEffect(() => {
    const n = ++visit.current;
    api.groupSearch().then(
      ({ search }) => {
        if (n !== visit.current) return;
        if (search === 'on') find(false);
        else if (search === 'ask') setView({ kind: 'offer', saving: null, error: null });
      },
      () => {}
    );
    return () => {
      visit.current++;
    };
  }, []);

  // The button just pressed is gone: the focus goes to the title of what replaced it, or to the heading
  // above when nothing did, without scrolling there. A focus the person moved elsewhere stays.
  useEffect(() => {
    if (!pressed.current || (document.activeElement && document.activeElement !== document.body)) return;
    if (view.kind === 'searching') title.current?.focus();
    else if (view.kind === 'hidden') heading.current?.focus({ preventScroll: true });
  }, [view.kind, heading]);

  // The button that showed the rest is gone: the focus goes on to the first group it showed.
  useEffect(() => {
    if (all) firstHidden.current?.querySelector('button')?.focus();
  }, [all]);

  const choose = (on: boolean) => {
    const n = visit.current;
    pressed.current = true;
    setView({ kind: 'offer', saving: on ? 'yes' : 'no', error: null });
    api.setGroupSearch(on).then(
      ({ search }) => {
        if (n !== visit.current) return;
        if (search !== 'on') return setView(HIDDEN);
        setAsked(true);
        find(true);
      },
      (error) => {
        if (n === visit.current) setView({ kind: 'offer', saving: null, error });
      }
    );
  };

  if (view.kind === 'hidden') return null;
  const offer = view.kind === 'offer' ? view : null;
  const problem = view.kind === 'offer' || view.kind === 'failed' ? view.error : connectError;
  return (
    <section className="card found" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} ref={title} tabIndex={-1} className="setting-title">
        {offer ? t.found.offerTitle : t.found.title}
      </h3>
      {offer && (
        <>
          <p className="small-note">{t.found.offerText}</p>
          <div className="found-choice">
            <Button type="button" className="btn btn-dark btn-sm" busy={offer.saving === 'yes'} disabled={offer.saving !== null} onClick={() => choose(true)}>
              {t.found.find}
            </Button>
            <Button type="button" className="btn btn-soft btn-sm" busy={offer.saving === 'no'} disabled={offer.saving !== null} onClick={() => choose(false)}>
              {t.found.notNow}
            </Button>
          </div>
        </>
      )}
      {/* Read out as it changes: the search, what it found and what went wrong. */}
      <div className="add-live" aria-live="polite">
        {view.kind === 'searching' && <PreviewSkeleton label={t.found.searching} />}
        {view.kind === 'results' && (
          <>
            {view.groups.length > 0 && (
              <ul className="found-list">
                {(all ? view.groups : view.groups.slice(0, FIRST)).map((g, i) => (
                  <li key={g.did} ref={i === FIRST ? firstHidden : undefined} className="group-preview">
                    <Avatar did={g.did} people={{ [g.did]: g.handle ?? null }} index={i} size={40} />
                    <span className="group-preview-text">
                      <strong id={`${id}-name-${i}`}>{groupName(g)}</strong>
                      <span className="small-note">{t.tiles.on(g.host)}</span>
                    </span>
                    <Button
                      type="button"
                      id={`${id}-connect-${i}`}
                      className="btn btn-dark btn-sm"
                      aria-labelledby={`${id}-connect-${i} ${id}-name-${i}`}
                      busy={busy === g.did}
                      disabled={busy !== null}
                      onClick={() => connect(g.did)}
                    >
                      {t.tiles.connectButton}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {!all && view.groups.length > FIRST && (
              <Button type="button" className="btn btn-soft btn-sm found-more" disabled={busy !== null} onClick={() => setAll(true)}>
                {t.found.showMore(view.groups.length - FIRST)}
              </Button>
            )}
            {view.groups.length === 0 && asked && <p className="small-note">{t.found.none}</p>}
            {view.incomplete && <p className="small-note">{t.found.incomplete}</p>}
          </>
        )}
        {problem !== null && <p className="error">{errorText(t, problem)}</p>}
      </div>
    </section>
  );
}
