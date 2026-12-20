import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import type { FoundGroup, From, GroupInfo } from './api.ts';
import { Avatar, Button } from './bits.tsx';
import { useConnect } from './connect.ts';
import { type SearchView, useGroupSearch, usePressFocus } from './group-search.ts';
import { groupName } from './names.ts';
import { type Dict, errorText, useT } from './i18n/index.tsx';

/** How many groups to connect show before the person asks for the rest. */
const FIRST = 5;

/**
 * A person's groups on other hosts: the offer to look for them, the search, then what was found. Takes
 * no room while that loads, nor when there is no search. While it loads, the live region is already there,
 * so the start of a search is read out.
 */
export function FoundGroups() {
  const t = useT();
  const id = useId();
  const { view, start, retry } = useGroupSearch();
  const title = useRef<HTMLHeadingElement>(null);
  const find = useRef<HTMLButtonElement>(null);
  const press = usePressFocus(view, title, find);

  if (view.kind === 'unavailable') return null;
  const loading = view.kind === 'loading';
  return (
    <section className={loading ? 'visually-hidden' : 'card found'} aria-labelledby={loading ? undefined : `${id}-title`}>
      {!loading && (
        <h2 id={`${id}-title`} ref={title} tabIndex={-1} className="setting-title">
          {view.kind === 'offer' ? t.found.offerTitle : t.found.title}
        </h2>
      )}
      {view.kind === 'offer' && (
        <>
          <p className="small-note">{t.found.offerText}</p>
          <Button ref={find} type="button" className="btn btn-dark btn-sm found-action" busy={view.saving} onClick={press(start)}>
            {t.found.find}
          </Button>
        </>
      )}
      {/* Read out as it changes: the search, what it found and what went wrong. */}
      <div className="add-live" aria-live="polite">
        <SearchStatus view={view} />
        {view.kind === 'done' && (
          <>
            {view.groups.length > 0 && <FoundList groups={view.groups} connected={[]} from="groups" />}
            {view.incomplete && <p className="small-note">{t.found.incomplete}</p>}
          </>
        )}
        {view.kind === 'offer' && view.error !== null && <p className="error">{errorText(t, view.error)}</p>}
        {view.kind === 'failed' && (
          <div className="add-retry">
            <p className="error">{errorText(t, view.error)}</p>
            <Button type="button" className="btn btn-dark btn-sm" onClick={press(retry)}>
              {t.found.retry}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

/** What a search that ended found, as a title. */
export const foundTitle = (t: Dict, count: number) => (count ? t.found.foundTitle(count) : t.found.none);

/**
 * That the search is running, then how many groups it found, counting the `connected` ones. Goes in a live
 * region that stays in place, so both are read out.
 */
export function SearchStatus({ view, connected = 0 }: { view: SearchView; connected?: number }) {
  const t = useT();
  if (view.kind === 'searching') {
    return (
      <span className="search-status">
        <span className="spinner" aria-hidden="true" />
        <span className="search-text">
          <strong>{t.found.searching}</strong>
          <span className="small-note">{t.found.wait}</span>
        </span>
        <span className="search-sweep" aria-hidden="true" />
      </span>
    );
  }
  if (view.kind !== 'done') return null;
  const count = view.groups.length + connected;
  return (
    <span className={count ? 'search-status done' : 'search-status none'}>
      <SearchMark count={count} />
      <strong>{foundTitle(t, count)}</strong>
    </span>
  );
}

/** The mark of a search that ended: a check, or 0 when nothing was found. */
export const SearchMark = ({ count }: { count: number }) => (
  <span className={count ? 'search-mark' : 'search-mark none'} aria-hidden="true">
    {count ? <Check /> : '0'}
  </span>
);

export const Check = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

/**
 * The groups found, those already connected first. Goes in a live region, which reads out a connect
 * that failed.
 */
export function FoundList({ groups, connected, from }: { groups: FoundGroup[]; connected: GroupInfo[]; from: From }) {
  const t = useT();
  const id = useId();
  const [all, setAll] = useState(false);
  const firstHidden = useRef<HTMLLIElement>(null);
  const { busy, error, connect } = useConnect(from);

  // The button that showed the rest is gone: the focus goes on to the first group it showed.
  useEffect(() => {
    if (all) firstHidden.current?.querySelector('button')?.focus();
  }, [all]);

  // The first rows rise one by one; the rest show at once when asked for.
  const row = (i: number) => ({ className: 'group-preview card-rise', style: { '--i': i } as CSSProperties });
  return (
    <>
      <ul className="found-list">
        {connected.map((g, i) => (
          <li key={g.did} {...row(i)}>
            <Avatar did={g.did} people={{ [g.did]: g.handle ?? null }} index={i} size={40} />
            <span className="group-preview-text">
              <strong>{groupName(g)}</strong>
            </span>
            <span className="found-connected">{t.found.connected}</span>
          </li>
        ))}
        {(all ? groups : groups.slice(0, FIRST)).map((g, i) => (
          <li
            key={g.did}
            ref={i === FIRST ? firstHidden : undefined}
            {...(i < FIRST ? row(connected.length + i) : { className: 'group-preview' })}
          >
            <Avatar did={g.did} people={{ [g.did]: g.handle ?? null }} index={connected.length + i} size={40} />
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
      {!all && groups.length > FIRST && (
        <Button type="button" className="btn btn-soft btn-sm found-action" disabled={busy !== null} onClick={() => setAll(true)}>
          {t.found.showMore(groups.length - FIRST)}
        </Button>
      )}
      {error !== null && <p className="error">{errorText(t, error)}</p>}
    </>
  );
}
