import { type ReactNode, type RefObject, useId } from 'react';
import type { GroupInfo } from './api.ts';
import { Button, Plus } from './bits.tsx';
import { ConnectGroup, connectInitial } from './ConnectGroup.tsx';
import { CreateGroupForm } from './CreateGroupForm.tsx';
import { SearchMark, SearchStatus } from './FoundGroups.tsx';
import type { SearchView } from './group-search.ts';
import { groupName } from './names.ts';
import type { Returned } from './Welcome.tsx';
import { errorText, useT } from './i18n/index.tsx';

export type AddForm = 'start' | 'connect';

/**
 * Starts or connects a group: the two choices, or the form of the one picked. `added` are the groups added
 * from here, the newest last. `children` goes above the choices. `returned` is what a sign-in started here
 * left to tell.
 */
export function AddStep({
  title,
  onNext,
  last,
  form,
  onForm,
  groups,
  added,
  returned,
  children
}: {
  title: RefObject<HTMLHeadingElement | null>;
  onNext: () => void;
  /** Whether this is the last step. */
  last: boolean;
  form: AddForm | null;
  onForm: (form: AddForm | null) => void;
  groups: GroupInfo[];
  added: GroupInfo[];
  returned: Returned | null;
  children?: ReactNode;
}) {
  const t = useT();
  const id = useId();
  const initial = connectInitial(returned?.error, returned?.group);

  if (form) {
    const back = (
      <button type="button" className="btn welcome-skip" onClick={() => onForm(null)}>
        {t.welcome.back}
      </button>
    );
    return (
      <>
        <h3 ref={title} tabIndex={-1} className="display md">
          {form === 'start' ? t.tiles.start : t.tiles.connect}
        </h3>
        {form === 'start' ? (
          <CreateGroupForm className="add-form" from="welcome-add" note={t.welcome.approve} back={back} />
        ) : (
          <>
            <ConnectGroup groups={groups} from="welcome-add" initial={initial} />
            <div className="welcome-actions">{back}</div>
          </>
        )}
      </>
    );
  }

  const newest = added.at(-1);
  const problem = !initial && returned?.error;
  return (
    <>
      <h3 ref={title} tabIndex={-1} className="display md" aria-describedby={newest || problem ? `${id}-outcome` : undefined}>
        {newest ? t.welcome.addAgainTitle : t.welcome.addTitle}
      </h3>
      <p>{newest ? t.welcome.addAgainText : t.welcome.addText}</p>
      {(newest || problem) && (
        <div id={`${id}-outcome`} className="welcome-live">
          {newest && (
            <span className="search-status done">
              <SearchMark count={1} />
              <strong>{newest.displayName || newest.handle ? t.welcome.ready(groupName(newest)) : t.welcome.readyUnnamed}</strong>
            </span>
          )}
          {problem && <p className="error">{t.errors[problem]}</p>}
        </div>
      )}
      <div className="welcome-ways">
        {children}
        <Way label={t.tiles.start} hint={t.welcome.startHint} tone="var(--pink)" onClick={() => onForm('start')}>
          <Plus />
        </Way>
        <Way label={t.tiles.connect} hint={t.welcome.connectHint} tone="var(--lav)" onClick={() => onForm('connect')}>
          <LinkIcon />
        </Way>
      </div>
      <div className="welcome-actions">
        <button type="button" className={newest ? 'btn btn-dark welcome-next' : 'btn welcome-skip'} onClick={onNext}>
          {!newest ? t.welcome.skip : last ? t.welcome.done : t.welcome.continue}
        </button>
      </div>
    </>
  );
}

/** The search left running in the step before: once it ends, the way back to what it found. */
export function SearchCard({
  view,
  connected,
  onOpen,
  onRetry
}: {
  view: SearchView;
  connected: number;
  onOpen: () => void;
  onRetry: () => void;
}) {
  const t = useT();
  if (view.kind === 'failed' || (view.kind === 'offer' && view.error !== null)) {
    return (
      <div className="add-retry">
        <p className="error">{errorText(t, view.error)}</p>
        <Button type="button" className="btn btn-dark btn-sm" onClick={onRetry}>
          {t.found.retry}
        </Button>
      </div>
    );
  }
  const status = <SearchStatus view={view} connected={connected} />;
  if (view.kind !== 'done' || view.groups.length + connected === 0) return status;
  return (
    <button type="button" className="welcome-found" onClick={onOpen}>
      {status}
      <Go />
    </button>
  );
}

function Way({ label, hint, tone, onClick, children }: { label: string; hint: string; tone: string; onClick: () => void; children: ReactNode }) {
  const id = useId();
  return (
    <button type="button" className="welcome-way" aria-labelledby={`${id}-label`} aria-describedby={`${id}-hint`} onClick={onClick}>
      <span className="add-ic" style={{ background: tone }}>
        {children}
      </span>
      <span className="add-label">
        <strong id={`${id}-label`}>{label}</strong>
        <span id={`${id}-hint`} className="add-hint">
          {hint}
        </span>
      </span>
      <Go />
    </button>
  );
}

const Go = () => (
  <svg className="welcome-go" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

const LinkIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2" />
  </svg>
);
