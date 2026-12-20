import { type RefObject, useEffect, useRef, useState } from 'react';
import { type GroupInfo, type GroupLookup, api } from './api.ts';
import { Button, LogoMark } from './bits.tsx';
import { useConnect } from './connect.ts';
import { type Problem, SignInProblem, connectInitial, connectOptions } from './ConnectGroup.tsx';
import { FoundList, SearchMark, foundTitle } from './FoundGroups.tsx';
import { type useGroupSearch, usePressFocus } from './group-search.ts';
import type { Returned } from './Welcome.tsx';
import { errorText, useT } from './i18n/index.tsx';

/**
 * Looks for the person's groups on other hosts: the offer, the search, then what it found, with the groups
 * `connected` from here marked. `returned` is what a sign-in started here left to tell.
 */
export function FindStep({
  title,
  onNext,
  search,
  connected,
  returned
}: {
  title: RefObject<HTMLHeadingElement | null>;
  onNext: () => void;
  search: ReturnType<typeof useGroupSearch>;
  connected: GroupInfo[];
  returned: Returned | null;
}) {
  const t = useT();
  const { view, start, retry } = search;
  const find = useRef<HTMLButtonElement>(null);
  const press = usePressFocus(view, title, find);
  const searching = view.kind === 'searching';
  const groups = view.kind === 'done' ? view.groups : [];
  const count = groups.length + connected.length;
  const ended = view.kind === 'done' || view.kind === 'failed';
  const problem = connectInitial(returned?.error, returned?.group);

  let heading: string = t.welcome.findTitle;
  let text: string | null = t.welcome.findText;
  if (searching) {
    heading = t.found.searching;
    text = t.welcome.asking;
  } else if (view.kind === 'done') {
    heading = foundTitle(t, count);
    text = groups.length ? t.welcome.foundText : count ? null : t.welcome.noneText;
  }

  return (
    <>
      {/* Read out as it changes: the search, what it found and what went wrong. */}
      <div className="welcome-live" aria-live="polite">
        <h3 ref={title} tabIndex={-1} className="display md">
          {heading}
        </h3>
        {text && <p>{text}</p>}
        {problem ? (
          <ReturnedProblem error={problem.error} group={problem.group} />
        ) : (
          returned?.error && <p className="error">{t.errors[returned.error]}</p>
        )}
        {view.kind === 'done' ? <SearchMark count={count} /> : view.kind !== 'failed' && <Hosts searching={searching} />}
        {count > 0 && <FoundList groups={groups} connected={connected} from="welcome-find" />}
        {view.kind === 'done' && view.incomplete && <p className="small-note">{t.found.incomplete}</p>}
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
      {view.kind === 'offer' && <p className="small-note">{t.found.offerText}</p>}
      <div className="welcome-actions">
        {searching || ended ? (
          // One button all along, so it keeps the focus when the search ends.
          <button type="button" className={searching ? 'btn btn-soft welcome-next' : 'btn btn-dark welcome-next'} onClick={onNext}>
            {searching ? t.welcome.keepGoing : t.welcome.continue}
          </button>
        ) : (
          <>
            <button type="button" className="btn welcome-skip" onClick={onNext}>
              {connected.length ? t.welcome.continue : t.welcome.skip}
            </button>
            {view.kind === 'offer' && (
              <Button ref={find} type="button" className="btn btn-dark" busy={view.saving} onClick={press(start)}>
                {t.found.find}
              </Button>
            )}
          </>
        )}
      </div>
    </>
  );
}

/** A sign-in that went wrong, told once the group has been looked up to name it. */
function ReturnedProblem({ error, group }: { error: Problem; group: string }) {
  const [found, setFound] = useState<GroupLookup | null>();
  const { busy, error: connectError, connect } = useConnect('welcome-find');
  const t = useT();
  useEffect(() => {
    let gone = false;
    const show = (g: GroupLookup | null) => {
      if (!gone) setFound(g);
    };
    api.lookupGroup(group).then(show, () => show(null));
    return () => {
      gone = true;
    };
  }, [group]);
  if (found === undefined) return null;
  return (
    <>
      <SignInProblem
        error={error}
        group={found ?? undefined}
        busy={busy !== null}
        onRetry={() => connect(group, connectOptions(group, { open: 'connect', error, group }))}
      />
      {connectError !== null && <p className="error">{errorText(t, connectError)}</p>}
    </>
  );
}

/** Afterm among other hosts; while searching, rings go out to them. */
const Hosts = ({ searching }: { searching: boolean }) => (
  <div className={searching ? 'welcome-hosts searching' : 'welcome-hosts'} aria-hidden="true">
    {searching && (
      <>
        <i />
        <i />
        <i />
      </>
    )}
    <div className="welcome-orbit">
      <svg viewBox="0 0 300 160" fill="none" stroke="#B9A8F5" strokeDasharray="3 5">
        <path d="M150 80 60 28M150 80 240 34M150 80 56 132M150 80 246 130" />
      </svg>
      <span className="welcome-orbit-mark">
        <LogoMark />
      </span>
      <span className="welcome-host" />
      <span className="welcome-host" />
      <span className="welcome-host" />
      <span className="welcome-host" />
    </div>
  </div>
);
