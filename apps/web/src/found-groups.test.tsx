import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FoundGroups, FoundList } from './FoundGroups.tsx';
import { GroupTiles } from './GroupTiles.tsx';
import { Home } from './Home.tsx';
import { memoryStorage, mockApi } from './test-util.ts';

const film = { did: 'did:plc:film', handle: 'film.groups.grain.social', displayName: 'Film club', host: 'groups.grain.social' };
const band = { did: 'did:plc:band', handle: 'band.grp.zeens.social', displayName: 'Band fund', host: 'grp.zeens.social' };

const SEARCH = 'GET /api/group-search';
const CHOOSE = 'PUT /api/group-search';
const FOUND = 'GET /api/found-groups';
const connectKey = (did: string) => `POST /api/groups/${encodeURIComponent(did)}/connect`;

const search = (state: string) => ({ json: { search: state } });
const found = (groups: object[], incomplete = false, state = 'on') => ({ json: { search: state, groups, incomplete } });
const failure = { status: 500, json: { error: 'InternalError' } };

const INCOMPLETE = 'Some hosts didn’t answer. You can still connect a group with its handle.';
const NONE = 'No other groups found';
const WENT_WRONG = 'Something went wrong. Try again.';

const assign = vi.fn();
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
/** Lets every answer already given arrive. */
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
/** Waits for the focus: an effect moves it, which may run after the DOM has changed. */
const focusOn = (element: () => Element) => waitFor(() => expect(document.activeElement).toBe(element()));
/** Runs the effects of what already shows: React runs those still pending before it renders anything else. */
const runEffects = () => void render(<></>);
const sayYes = async () => fireEvent.click(await screen.findByRole('button', { name: 'Find my groups' }));

/** Holds back the answers to a path until the returned function is called. */
function hold(path: string) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const answer = globalThis.fetch as unknown as (input: string, init?: RequestInit) => Promise<Response>;
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const response = await answer(input, init);
    if (input === path) await gate;
    return response;
  });
  return release;
}

beforeEach(() => {
  memoryStorage();
  memoryStorage('sessionStorage');
  vi.stubGlobal('location', { ...window.location, assign });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  assign.mockReset();
});

describe('found groups', () => {
  it.each(['ask', 'off'])('offers the search while it is not on: %s', async (state) => {
    const calls = mockApi({ [SEARCH]: search(state) });
    render(<FoundGroups />);
    const section = await screen.findByRole('region', { name: 'Find your groups on other hosts' });
    expect(section.textContent).toContain(
      'We’ll ask every group host we know of, including ones added later, which groups you’re in. Each host will see your account’s address (DID), even if you have no groups there. You can turn this off in Settings.'
    );
    expect(within(section).getAllByRole('button').map((b) => b.textContent)).toEqual(['Find my groups']);
    await settle();
    expect(calls.map((c) => c.key)).toEqual([SEARCH]);
  });

  it('finds groups after a yes', async () => {
    const calls = mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([film, band]) });
    render(<FoundGroups />);
    await sayYes();
    const section = await screen.findByRole('region', { name: 'Found on other hosts' });
    await screen.findByText('Film club');
    expect(within(section).getByText('We found 2 of your groups')).toBeTruthy();
    expect(within(section).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('on groups.grain.social')).toBeTruthy();
    expect(screen.queryByText(NONE)).toBeNull();
    expect(screen.queryByText(INCOMPLETE)).toBeNull();
    expect(calls).toEqual([
      { key: SEARCH, body: undefined },
      { key: CHOOSE, body: { on: true } },
      { key: FOUND, body: undefined }
    ]);
  });

  it('asks no host before the yes is saved', async () => {
    const calls = mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([film]) });
    render(<FoundGroups />);
    await screen.findByText('Find my groups');
    const release = hold('/api/group-search');
    await sayYes();
    await settle();
    expect(calls.map((c) => c.key)).toEqual([SEARCH, CHOOSE]);
    expect(button('Find my groups').getAttribute('aria-busy')).toBe('true');
    release();
    expect(await screen.findByText('Film club')).toBeTruthy();
  });

  it('says it is looking in the live region that then holds the results, and moves focus there after a yes', async () => {
    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([film]) });
    const release = hold('/api/found-groups');
    render(<FoundGroups />);
    await sayYes();
    const live = (await screen.findByText('Looking for your groups…')).closest('[aria-live="polite"]');
    expect(live).toBeTruthy();
    expect(live!.textContent).toContain('This can take up to 15 seconds.');
    await focusOn(() => screen.getByRole('heading', { name: 'Found on other hosts' }));
    release();
    expect((await screen.findByText('We found 1 of your groups')).closest('[aria-live="polite"]')).toBe(live);
    expect(screen.getByText('Film club').closest('[aria-live="polite"]')).toBe(live);
    expect(screen.queryByText('Looking for your groups…')).toBeNull();
  });

  it('searches on load once turned on, leaving focus alone', async () => {
    const calls = mockApi({ [SEARCH]: search('on'), [FOUND]: found([film]) });
    const release = hold('/api/found-groups');
    render(
      <StrictMode>
        <FoundGroups />
      </StrictMode>
    );
    await screen.findByText('Looking for your groups…');
    runEffects();
    expect(document.activeElement).toBe(document.body);
    release();
    expect(await screen.findByText('Film club')).toBeTruthy();
    expect(calls.filter((c) => c.key === FOUND)).toHaveLength(1);
  });

  it('has the live region in place, out of sight, before the search starts', async () => {
    mockApi({ [SEARCH]: search('on'), [FOUND]: found([film]) });
    const release = hold('/api/group-search');
    const releaseFound = hold('/api/found-groups');
    const { container } = render(<FoundGroups />);
    const live = container.querySelector('[aria-live="polite"]')!;
    expect(live.innerHTML).toBe('');
    expect(container.textContent).toBe('');
    expect(live.closest('.visually-hidden')).toBeTruthy();
    release();
    expect((await screen.findByText('Looking for your groups…')).closest('[aria-live="polite"]')).toBe(live);
    expect(live.closest('.visually-hidden')).toBeNull();
    releaseFound();
    expect((await screen.findByText('Film club')).closest('[aria-live="polite"]')).toBe(live);
  });

  it('keeps the offer when saving fails', async () => {
    const calls = mockApi({ [SEARCH]: search('ask'), [CHOOSE]: failure });
    render(<FoundGroups />);
    await sayYes();
    expect((await screen.findByText(WENT_WRONG)).closest('[aria-live="polite"]')).toBeTruthy();
    expect(button('Find my groups').disabled).toBe(false);
    expect(calls.some((c) => c.key === FOUND)).toBe(false);
  });

  it.each([
    ['fails', failure],
    ['comes back off', search('off')]
  ])('keeps the focus on the offer’s button when saving %s', async (_, answer) => {
    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: answer });
    render(<FoundGroups />);
    const find = await screen.findByRole('button', { name: 'Find my groups' });
    // Like a browser, the click leaves the focus on nothing: the button is disabled while it saves.
    fireEvent.click(find);
    expect(document.activeElement).toBe(document.body);
    await waitFor(() => expect(find.getAttribute('aria-busy')).toBeNull());
    await focusOn(() => find);
  });

  it('says nothing was found, after a yes and on a later visit', async () => {
    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([]) });
    render(<FoundGroups />);
    await sayYes();
    expect((await screen.findByText(NONE)).closest('[aria-live="polite"]')).toBeTruthy();
    cleanup();

    mockApi({ [SEARCH]: search('on'), [FOUND]: found([]) });
    render(<FoundGroups />);
    expect(await screen.findByText(NONE)).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByText(INCOMPLETE)).toBeNull();
  });

  it('says some hosts did not answer', async () => {
    mockApi({ [SEARCH]: search('on'), [FOUND]: found([film], true) });
    render(<FoundGroups />);
    expect(await screen.findByText(INCOMPLETE)).toBeTruthy();
    expect(screen.getByText('Film club')).toBeTruthy();
    cleanup();

    mockApi({ [SEARCH]: search('on'), [FOUND]: found([], true) });
    render(<FoundGroups />);
    expect(await screen.findByText(INCOMPLETE)).toBeTruthy();
    expect(screen.getByText(NONE)).toBeTruthy();
  });

  it('tells a failed search, and moves focus to the title when trying again', async () => {
    let fail = true;
    const calls = mockApi({ [SEARCH]: search('on'), [FOUND]: () => (fail ? failure : found([film])) });
    render(<FoundGroups />);
    expect((await screen.findByText(WENT_WRONG)).closest('[aria-live="polite"]')).toBeTruthy();
    runEffects();
    expect(document.activeElement).toBe(document.body);
    fail = false;
    button('Try again').focus();
    fireEvent.click(button('Try again'));
    await focusOn(() => screen.getByRole('heading', { name: 'Found on other hosts' }));
    expect(await screen.findByText('Film club')).toBeTruthy();
    expect(screen.queryByText(WENT_WRONG)).toBeNull();
    expect(calls.map((c) => c.key)).toEqual([SEARCH, FOUND, FOUND]);
  });

  it('offers again when the search was turned off elsewhere meanwhile, keeping the focus on the title', async () => {
    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([], false, 'off') });
    const release = hold('/api/found-groups');
    render(<FoundGroups />);
    await sayYes();
    await screen.findByText('Looking for your groups…');
    release();
    await screen.findByRole('button', { name: 'Find my groups' });
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Find your groups on other hosts' }));
  });

  it('starts no search when it is gone before the choice is known', async () => {
    const calls = mockApi({ [SEARCH]: search('on'), [FOUND]: found([film]) });
    const release = hold('/api/group-search');
    const { unmount } = render(<FoundGroups />);
    unmount();
    release();
    await settle();
    expect(calls.map((c) => c.key)).toEqual([SEARCH]);
  });

  it('connects a found group', async () => {
    const calls = mockApi({
      [SEARCH]: search('on'),
      [FOUND]: found([film, band]),
      [connectKey(film.did)]: { json: { url: 'https://groups.grain.social/authorize' } }
    });
    render(<FoundGroups />);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Film club' }));
    expect(button('Connect Film club').getAttribute('aria-busy')).toBe('true');
    expect(button('Connect Band fund').disabled).toBe(true);
    expect(button('Connect Band fund').getAttribute('aria-busy')).toBeNull();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://groups.grain.social/authorize'));
    expect(calls.at(-1)).toEqual({ key: connectKey(film.did), body: { from: 'groups' } });
    expect(sessionStorage.getItem('afterm.connecting')).toBe(film.did);
  });

  it('lets the person connect again after coming back from the page cache', async () => {
    mockApi({
      [SEARCH]: search('on'),
      [FOUND]: found([film, band]),
      [connectKey(film.did)]: { json: { url: 'https://groups.grain.social/authorize' } }
    });
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { unmount } = render(
      <StrictMode>
        <FoundGroups />
      </StrictMode>
    );
    const show = (persisted: boolean) =>
      act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })));
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Film club' }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    show(false);
    expect(button('Connect Band fund').disabled).toBe(true);
    show(true);
    expect(button('Connect Film club').disabled).toBe(false);
    expect(button('Connect Film club').getAttribute('aria-busy')).toBeNull();
    expect(button('Connect Band fund').disabled).toBe(false);

    unmount();
    const listeners = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.filter(([type]) => type === 'pageshow').map(([, fn]) => fn);
    expect(listeners(add).length).toBeGreaterThan(0);
    expect(listeners(remove)).toEqual(listeners(add));
    add.mockRestore();
    remove.mockRestore();
  });

  it('tells a connect that failed and lets the person try again', async () => {
    mockApi({ [SEARCH]: search('on'), [FOUND]: found([film, band]), [connectKey(film.did)]: failure });
    render(
      <StrictMode>
        <FoundGroups />
      </StrictMode>
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Film club' }));
    expect((await screen.findByText(WENT_WRONG)).closest('[aria-live="polite"]')).toBeTruthy();
    expect(button('Connect Film club').disabled).toBe(false);
    expect(button('Connect Band fund').disabled).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  it('names each connect button for its group', async () => {
    const nameless = { did: 'did:plc:nameless', host: 'pds.test' };
    const handleOnly = { did: 'did:plc:hikers', handle: 'hikers.pds.test', host: 'pds.test' };
    mockApi({ [SEARCH]: search('on'), [FOUND]: found([film, handleOnly, nameless]) });
    render(<FoundGroups />);
    expect((await screen.findByRole('button', { name: 'Connect Film club' })).textContent).toBe('Connect');
    expect(button('Connect @hikers.pds.test')).toBeTruthy();
    expect(button('Connect did:plc:nameless')).toBeTruthy();
  });

  const many = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ did: `did:plc:many${i}`, displayName: `Group ${i + 1}`, host: `h${i % 3}.test` }));

  it('shows 5 groups, and the rest when asked', async () => {
    mockApi({ [SEARCH]: search('on'), [FOUND]: found(many(8)) });
    render(
      <StrictMode>
        <FoundGroups />
      </StrictMode>
    );
    const more = await screen.findByRole('button', { name: 'Show 3 more' });
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    runEffects();
    expect(document.activeElement).toBe(document.body);
    more.focus();
    fireEvent.click(more);
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    expect(screen.queryByRole('button', { name: /more/ })).toBeNull();
    await focusOn(() => button('Connect Group 6'));
  });

  it('marks connected groups', () => {
    const ski = { did: 'did:plc:ski', displayName: 'Ski trip', connected: true };
    render(<FoundList groups={[film, band]} connected={[ski]} from="welcome-find" />);
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('strong')!.textContent)).toEqual(['Ski trip', 'Film club', 'Band fund']);
    expect(within(rows[0]!).getByText('Connected')).toBeTruthy();
    expect(within(rows[0]!).queryByRole('button')).toBeNull();
    expect(within(rows[1]!).queryByText('Connected')).toBeNull();
    expect(button('Connect Film club')).toBeTruthy();
  });

  it('shows 5 groups to connect however many are connected', () => {
    render(<FoundList groups={many(6)} connected={[{ did: film.did, displayName: 'Film club' }]} from="groups" />);
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    expect(button('Show 1 more')).toBeTruthy();
  });

  it('shows 5 groups without a button for more', async () => {
    mockApi({ [SEARCH]: search('on'), [FOUND]: found(many(5)) });
    render(<FoundGroups />);
    await screen.findByText('Group 5');
    expect(screen.queryByRole('button', { name: /more/ })).toBeNull();
  });

  it.each([
    ['unavailable', search('unavailable')],
    ['a failed first load', failure]
  ])('stays out of the way: %s', async (_, answer) => {
    const calls = mockApi({ [SEARCH]: answer, [FOUND]: found([film]) });
    const { container } = render(<FoundGroups />);
    await settle();
    expect(container.innerHTML).toBe('');
    expect(calls.map((c) => c.key)).toEqual([SEARCH]);
  });
});

describe('Home', () => {
  it('shows groups while the search is still running', async () => {
    mockApi({
      'GET /api/groups': { json: { groups: [{ did: 'did:plc:flat', displayName: 'Flatmates', connected: true }] } },
      [SEARCH]: search('on'),
      [FOUND]: found([film])
    });
    const release = hold('/api/found-groups');
    const { container } = render(<Home me="did:plc:me" />);
    const card = await screen.findByText('Flatmates');
    const looking = await screen.findByText('Looking for your groups…');
    const tiles = container.querySelector('.tiles-row')!;
    expect(card.compareDocumentPosition(looking) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(looking.compareDocumentPosition(tiles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    release();
    expect(await screen.findByText('Film club')).toBeTruthy();
  });

  it('leaves the focus where the person moved it while saving', async () => {
    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([film]) });
    render(<Home me="did:plc:me" />);
    const find = await screen.findByRole('button', { name: 'Find my groups' });
    const release = hold('/api/group-search');
    const releaseFound = hold('/api/found-groups');
    find.focus();
    fireEvent.click(find);
    const tile = button('Start a new group');
    tile.focus();
    release();
    await screen.findByText('Looking for your groups…');
    runEffects();
    expect(document.activeElement).toBe(tile);
    releaseFound();
    await settle();
    expect(document.activeElement).toBe(tile);
  });

  it('leaves the focus alone when a later visit finds nothing', async () => {
    mockApi({ [SEARCH]: search('on'), [FOUND]: found([]) });
    render(<Home me="did:plc:me" />);
    await screen.findByText(NONE);
    runEffects();
    expect(document.activeElement).toBe(document.body);
  });
});

describe('connect tile', () => {
  it('drops a failed connect’s error once another group is typed', async () => {
    mockApi({
      'GET /api/group-lookup?q=film.groups.grain.social': { json: { ...film, isGroup: true, connected: false } },
      [connectKey(film.did)]: failure
    });
    render(<GroupTiles groups={[]} />);
    fireEvent.click(button('Connect a group'));
    const field = screen.getByLabelText('Its handle or a link to it');
    fireEvent.change(field, { target: { value: 'film.groups.grain.social' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
    await screen.findByText(WENT_WRONG);
    fireEvent.change(field, { target: { value: 'x' } });
    expect(screen.queryByText(WENT_WRONG)).toBeNull();
  });
});
