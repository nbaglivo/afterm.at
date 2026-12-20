import type { GroupInfo } from './api.ts';

const CREATED = 'afterm.createdGroup';

/** Where a group was created: the welcome screen, Manage groups, or the new group page. */
export type Place = 'welcome' | 'groups' | 'new';
export type CreatedGroup = GroupInfo & { place: Place };

type Stored = { did: string; name?: string; place: Place };
const isStored = (v: Partial<Stored> | null): v is Stored =>
  typeof v?.did === 'string' &&
  (v.name === undefined || typeof v.name === 'string') &&
  (v.place === 'welcome' || v.place === 'groups' || v.place === 'new');

// For when the browser keeps no storage: remembered until the page is loaded again.
let kept: Stored | null = null;

function read(): Stored | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(CREATED) ?? 'null');
    return isStored(v) ? v : kept;
  } catch {
    return kept;
  }
}

/** The group this tab created but hasn't finished connecting, so a reload never leads to a second one. */
export const createdGroup = {
  /** The group, if it was created at that place. */
  get(place: Place): GroupInfo | null {
    const created = read();
    return created?.place === place ? { did: created.did, displayName: created.name } : null;
  },
  /** The group, wherever it was created. */
  any(): CreatedGroup | null {
    const created = read();
    return created && { did: created.did, displayName: created.name, place: created.place };
  },
  set(group: GroupInfo, place: Place) {
    const created = { did: group.did, name: group.displayName, place };
    kept = null;
    try {
      sessionStorage.setItem(CREATED, JSON.stringify(created));
    } catch {
      kept = created;
    }
  },
  /** Forgets the group, or only if it is `did`. */
  clear(did?: string) {
    if (did !== undefined && read()?.did !== did) return;
    kept = null;
    try {
      sessionStorage.removeItem(CREATED);
    } catch {
      // Nothing kept.
    }
  }
};
