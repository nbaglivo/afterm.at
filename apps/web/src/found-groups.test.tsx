import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode, createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FoundGroups } from './FoundGroups.tsx';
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
const NONE = 'No other groups found.';
const WENT_WRONG = 'Something went wrong. Try again.';

const assign = vi.fn();
const heading = createRef<HTMLHeadingElement>();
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
  it('offers the search until it is answered', async () => {
    const calls = mockApi({ [SEARCH]: search('ask') });
    render(<FoundGroups heading={heading} />);
    const section = await screen.findByRole('region', { name: 'Find your groups on other hosts' });
    expect(section.textContent).toContain(
      'We’ll ask every group host we know of, including ones added later, which groups you’re in. Each host will see your account’s address (DID), even if you have no groups there. You can turn this off in Settings.'
    );
    expect(within(section).getAllByRole('button').map((b) => b.textContent)).toEqual(['Find my groups', 'Not now']);
    await settle();
    expect(calls.map((c) => c.key)).toEqual([SEARCH]);
  });

  it('finds groups after a yes', async () => {
    const calls = mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([film, band]) });
    render(<FoundGroups heading={heading} />);
    await sayYes();
    const section = await screen.findByRole('region', { name: 'Found on other hosts' });
    await screen.findByText('Film club');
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
    render(<FoundGroups heading={heading} />);
    await screen.findByText('Not now');
    const release = hold('/api/group-search');
    await sayYes();
    await settle();
    expect(calls.map((c) => c.key)).toEqual([SEARCH, CHOOSE]);
    expect(button('Find my groups').getAttribute('aria-busy')).toBe('true');
    expect(button('Not now').disabled).toBe(true);
    release();
    expect(await screen.findByText('Film club')).toBeTruthy();
  });

  it('says it is looking in the live region that then holds the results, and moves focus there after a yes', async () => {
    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([film]) });
    const release = hold('/api/found-groups');
    render(<FoundGroups heading={heading} />);
    await sayYes();
    const live = (await screen.findByText('Looking for your groups…')).closest('[aria-live="polite"]');
    expect(live).toBeTruthy();
    await focusOn(() => screen.getByRole('heading', { name: 'Found on other hosts' }));
    release();
    expect((await screen.findByText('Film club')).closest('[aria-live="polite"]')).toBe(live);
    expect(screen.queryByText('Looking for your groups…')).toBeNull();
  });

  it('searches on load once turned on, leaving focus alone', async () => {
    const calls = mockApi({ [SEARCH]: search('on'), [FOUND]: found([film]) });
    const release = hold('/api/found-groups');
    render(
      <StrictMode>
        <FoundGroups heading={heading} />
      </StrictMode>
    );
    await screen.findByText('Looking for your groups…');
    runEffects();
    expect(document.activeElement).toBe(document.body);
    release();
    expect(await screen.findByText('Film club')).toBeTruthy();
    expect(calls.filter((c) => c.key === FOUND)).toHaveLength(1);
  });

  it('hides the offer on not now', async () => {
    const calls = mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('off') });
    const { container } = render(<FoundGroups heading={heading} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(container.innerHTML).toBe(''));
    expect(calls.slice(1)).toEqual([{ key: CHOOSE, body: { on: false } }]);
  });

  it.each(['Find my groups', 'Not now'])('keeps the offer when saving fails: %s', async (name) => {
    const calls = mockApi({ [SEARCH]: search('ask'), [CHOOSE]: failure });
    render(<FoundGroups heading={heading} />);
    fireEvent.click(await screen.findByRole('button', { name }));
    expect((await screen.findByText(WENT_WRONG)).closest('[aria-live="polite"]')).toBeTruthy();
    expect(button('Find my groups').disabled).toBe(false);
    expect(button('Not now').disabled).toBe(false);
    expect(calls.some((c) => c.key === FOUND)).toBe(false);
  });

  it('says when nothing was found, only right after a yes', async () => {
    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([]) });
    render(<FoundGroups heading={heading} />);
    await sayYes();
    expect(await screen.findByText(NONE)).toBeTruthy();
    cleanup();

    const calls = mockApi({ [SEARCH]: search('on'), [FOUND]: found([]) });
    const { container } = render(<FoundGroups heading={heading} />);
    await waitFor(() => expect(calls.some((c) => c.key === FOUND)).toBe(true));
    await waitFor(() => expect(container.innerHTML).toBe(''));
  });

  it('says when some hosts did not answer', async () => {
    mockApi({ [SEARCH]: search('on'), [FOUND]: found([film], true) });
    render(<FoundGroups heading={heading} />);
    expect(await screen.findByText(INCOMPLETE)).toBeTruthy();
    expect(screen.getByText('Film club')).toBeTruthy();
    cleanup();

    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([], true) });
    render(<FoundGroups heading={heading} />);
    await sayYes();
    expect(await screen.findByText(INCOMPLETE)).toBeTruthy();
    cleanup();

    const calls = mockApi({ [SEARCH]: search('on'), [FOUND]: found([], true) });
    const { container } = render(<FoundGroups heading={heading} />);
    await waitFor(() => expect(calls.some((c) => c.key === FOUND)).toBe(true));
    await settle();
    expect(container.innerHTML).toBe('');
  });

  it('tells a failed search right after a yes, and not on a later visit', async () => {
    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: failure });
    render(<FoundGroups heading={heading} />);
    await sayYes();
    expect(await screen.findByText(WENT_WRONG)).toBeTruthy();
    cleanup();

    const calls = mockApi({ [SEARCH]: search('on'), [FOUND]: failure });
    const { container } = render(<FoundGroups heading={heading} />);
    await waitFor(() => expect(calls.some((c) => c.key === FOUND)).toBe(true));
    await waitFor(() => expect(container.innerHTML).toBe(''));
  });

  it('shows nothing when the search was turned off elsewhere meanwhile', async () => {
    const calls = mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([], false, 'off') });
    const { container } = render(<FoundGroups heading={heading} />);
    await sayYes();
    await waitFor(() => expect(calls.some((c) => c.key === FOUND)).toBe(true));
    await waitFor(() => expect(container.innerHTML).toBe(''));
  });

  it('starts no search when it is gone before the choice is known', async () => {
    const calls = mockApi({ [SEARCH]: search('on'), [FOUND]: found([film]) });
    const release = hold('/api/group-search');
    const { unmount } = render(<FoundGroups heading={heading} />);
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
    render(<FoundGroups heading={heading} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Film club' }));
    expect(button('Connect Film club').getAttribute('aria-busy')).toBe('true');
    expect(button('Connect Band fund').disabled).toBe(true);
    expect(button('Connect Band fund').getAttribute('aria-busy')).toBeNull();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://groups.grain.social/authorize'));
    expect(calls.at(-1)).toEqual({ key: connectKey(film.did), body: { from: 'home' } });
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
        <FoundGroups heading={heading} />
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
        <FoundGroups heading={heading} />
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
    render(<FoundGroups heading={heading} />);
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
        <FoundGroups heading={heading} />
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

  it('shows 5 groups without a button for more', async () => {
    mockApi({ [SEARCH]: search('on'), [FOUND]: found(many(5)) });
    render(<FoundGroups heading={heading} />);
    await screen.findByText('Group 5');
    expect(screen.queryByRole('button', { name: /more/ })).toBeNull();
  });

  it.each([
    ['unavailable', search('unavailable')],
    ['off', search('off')],
    ['a failed first load', failure]
  ])('stays out of the way: %s', async (_, answer) => {
    const calls = mockApi({ [SEARCH]: answer, [FOUND]: found([film]) });
    const { container } = render(<FoundGroups heading={heading} />);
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

  const yourGroups = () => screen.getByRole('heading', { name: 'Your groups' });
  const gone = () => waitFor(() => expect(document.querySelector('.found')).toBeNull());
  const press = async (name: string) => {
    const b = await screen.findByRole('button', { name });
    b.focus();
    fireEvent.click(b);
  };

  it('moves the focus to Your groups after not now', async () => {
    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('off') });
    render(<Home me="did:plc:me" />);
    await press('Not now');
    await gone();
    await focusOn(yourGroups);
  });

  it.each([
    ['saving it', search('off'), found([])],
    ['searching', search('on'), found([], false, 'off')]
  ])('moves the focus to Your groups when a yes comes back as off: %s', async (_, choice, result) => {
    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: choice, [FOUND]: result });
    render(<Home me="did:plc:me" />);
    await press('Find my groups');
    await gone();
    await focusOn(yourGroups);
  });

  it.each([
    ['Not now', search('off')],
    ['Find my groups', search('on')]
  ])('leaves the focus where the person moved it while saving: %s', async (name, choice) => {
    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: choice, [FOUND]: found([film]) });
    render(<Home me="did:plc:me" />);
    await screen.findByText('Not now');
    const release = hold('/api/group-search');
    const releaseFound = hold('/api/found-groups');
    await press(name);
    const tile = button('Start a new group');
    tile.focus();
    release();
    if (name === 'Not now') await gone();
    else await screen.findByText('Looking for your groups…');
    runEffects();
    expect(document.activeElement).toBe(tile);
    releaseFound();
    await settle();
    expect(document.activeElement).toBe(tile);
  });

  it('leaves the focus alone when a later visit finds nothing', async () => {
    mockApi({ [SEARCH]: search('on'), [FOUND]: found([]) });
    const release = hold('/api/found-groups');
    render(<Home me="did:plc:me" />);
    await screen.findByText('Looking for your groups…');
    release();
    await gone();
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
