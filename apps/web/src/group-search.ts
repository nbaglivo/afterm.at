import { type RefObject, useEffect, useRef, useState } from 'react';
import { type FoundGroup, type SearchState, api } from './api.ts';

export type SearchView =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'offer'; saving: boolean; error: unknown }
  | { kind: 'searching' }
  | { kind: 'done'; groups: FoundGroup[]; incomplete: boolean }
  | { kind: 'failed'; error: unknown };

/** What shows while the search isn't on: the offer, also after it was turned off. */
const notOn = (search: SearchState): SearchView =>
  search === 'unavailable' ? { kind: 'unavailable' } : { kind: 'offer', saving: false, error: null };

/**
 * The search for a person's groups on other hosts. Hosts are only asked once the search is known to be
 * on: right away if it already was, else after `start` has saved the yes. `known` is the choice when the
 * caller has already loaded it; with `unavailable`, no host is ever asked.
 */
export function useGroupSearch(known?: SearchState): {
  view: SearchView;
  /** Whether the person pressed "Find my groups" on this visit. */
  asked: boolean;
  /** Saves the yes, then searches. */
  start: () => void;
  /** Searches again. */
  retry: () => void;
} {
  const [view, setView] = useState<SearchView>(() =>
    known === undefined ? { kind: 'loading' } : known === 'on' ? { kind: 'searching' } : notOn(known)
  );
  const [asked, setAsked] = useState(false);
  // Changes when the page goes away, so answers that arrive later are dropped.
  const visit = useRef(0);

  const find = () => {
    const n = visit.current;
    setView({ kind: 'searching' });
    api.foundGroups().then(
      ({ search, groups, incomplete }) => {
        if (n === visit.current) setView(search === 'on' ? { kind: 'done', groups, incomplete } : notOn(search));
      },
      (error) => {
        if (n === visit.current) setView({ kind: 'failed', error });
      }
    );
  };

  useEffect(() => {
    const n = ++visit.current;
    if (known === 'on') find();
    if (known === undefined) {
      api.groupSearch().then(
        ({ search }) => {
          if (n !== visit.current) return;
          if (search === 'on') find();
          else setView(notOn(search));
        },
        () => {
          if (n === visit.current) setView({ kind: 'unavailable' });
        }
      );
    }
    return () => {
      visit.current++;
    };
  }, []);

  const start = () => {
    const n = visit.current;
    setAsked(true);
    setView({ kind: 'offer', saving: true, error: null });
    api.setGroupSearch(true).then(
      ({ search }) => {
        if (n !== visit.current) return;
        if (search === 'on') find();
        else setView(notOn(search));
      },
      (error) => {
        if (n === visit.current) setView({ kind: 'offer', saving: false, error });
      }
    );
  };

  return { view, asked, start, retry: find };
}

/**
 * Wraps what a button of the search does, for when that button goes: the focus moves to the title of what
 * replaced it, or back to the offer's button, which lost it while saving. A focus the person moved
 * elsewhere stays.
 */
export function usePressFocus(
  view: SearchView,
  title: RefObject<HTMLElement | null>,
  find: RefObject<HTMLElement | null>
): (action: () => void) => () => void {
  const pressed = useRef(false);
  const saving = view.kind === 'offer' && view.saving;
  useEffect(() => {
    if (!pressed.current || saving) return;
    pressed.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    (view.kind === 'offer' ? find : title).current?.focus();
  }, [view.kind, saving]);
  return (action) => () => {
    pressed.current = true;
    action();
  };
}
