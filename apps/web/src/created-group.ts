import type { GroupInfo } from './api.ts';

const CREATED = 'afterm.createdGroup';

/** Where a group was created: the welcome screen, Manage groups, or the new group page. */
export type Place = 'welcome' | 'groups' | 'new';
export type CreatedGroup = GroupInfo & {
  place: Place;
  /** When it was created: later ones are greater. */
  at: number;
  /** Its first-time setup failed, which /api/groups can't tell. */
  unready?: true;
};

const isCreated = (v: Partial<CreatedGroup> | null): v is CreatedGroup =>
  typeof v?.did === 'string' &&
  typeof v.at === 'number' &&
  (v.place === 'welcome' || v.place === 'groups' || v.place === 'new');

// For when the browser keeps no storage: remembered until the page is loaded again.
let kept: CreatedGroup[] | null = null;
let last = 0;

/** The one group kept before this list, as `{ did, name, from? }`: without `from`, from the new group page. */
const PLACES = new Map<unknown, Place>([
  ['groups', 'groups'],
  ['welcome-add', 'welcome'],
  [undefined, 'new']
]);
function fromBefore(v: { did?: unknown; name?: unknown; from?: unknown }): CreatedGroup[] {
  const place = PLACES.get(v.from);
  return typeof v.did === 'string' && typeof v.name === 'string' && place
    ? [{ did: v.did, displayName: v.name, place, at: 0 }]
    : [];
}

function read(): CreatedGroup[] {
  if (kept) return kept;
  try {
    const v = JSON.parse(sessionStorage.getItem(CREATED) ?? '[]');
    if (Array.isArray(v)) return v.filter(isCreated);
    return v && typeof v === 'object' ? fromBefore(v) : [];
  } catch {
    return [];
  }
}

function write(groups: CreatedGroup[]) {
  kept = null;
  try {
    if (groups.length) sessionStorage.setItem(CREATED, JSON.stringify(groups));
    else sessionStorage.removeItem(CREATED);
  } catch {
    if (groups.length) kept = groups;
  }
}

/** The groups this tab created but hasn't finished connecting, so a reload never leads to creating one again. */
export const createdGroup = {
  /** All of them, the oldest first. */
  list: (): CreatedGroup[] => read(),
  find: (did: string): CreatedGroup | undefined => read().find((g) => g.did === did),
  /** The latest one created at that place. */
  get: (place: Place): GroupInfo | null => read().findLast((g) => g.place === place) ?? null,
  /** Adds the group, or replaces what is known of it. One that was cleared goes back to its turn. */
  set(group: GroupInfo & Partial<CreatedGroup>, place: Place) {
    const at = group.at ?? (last = Math.max(Date.now(), last + 1));
    const others = read().filter((g) => g.did !== group.did);
    write([...others, { ...group, place, at }].sort((a, b) => a.at - b.at));
  },
  /** Forgets them all, or only `did`. */
  clear(did?: string) {
    if (did === undefined) write([]);
    else if (createdGroup.find(did)) write(read().filter((g) => g.did !== did));
  }
};
