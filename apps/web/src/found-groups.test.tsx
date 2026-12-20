import { act, cleanup, fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import { type ReactNode, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApprovalsProvider } from './approvals.tsx';
import { FoundGroups, FoundList } from './FoundGroups.tsx';
import { GroupTiles } from './GroupTiles.tsx';
import { ManageGroups } from './ManageGroups.tsx';
import { fakeTabs, memoryStorage, mockApi } from './test-util.ts';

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
let tabs: ReturnType<typeof fakeTabs>;
/** Renders inside the approvals, as the app does. */
const render = (ui: ReactNode) => rtlRender(<ApprovalsProvider>{ui}</ApprovalsProvider>);
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
/** Lets every answer already given arrive. */
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
/** Waits for the focus: an effect moves it, which may run after the DOM has changed. */
const focusOn = (element: () => Element) => waitFor(() => expect(document.activeElement).toBe(element()));
/** Runs the effects of what already shows: React runs those still pending before it renders anything else. */
const runEffects = () => void rtlRender(<></>);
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
  tabs = fakeTabs();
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

  const HOST = 'https://groups.grain.social/authorize';
  const WAITING = 'Waiting for you to approve it in the other tab';
  /** Groups found, Film club's connect answered unless `routes` says otherwise, and /api/groups listing `connected`. */
  const serve = (routes: Parameters<typeof mockApi>[0] = {}) => {
    const listed = { connected: [] as string[] };
    const calls = mockApi({
      [SEARCH]: search('on'),
      [FOUND]: found([film, band]),
      [connectKey(film.did)]: { json: { url: HOST } },
      [connectKey(band.did)]: { json: { url: HOST } },
      'GET /api/groups': () => ({
        json: { groups: [film, band].map((g) => ({ did: g.did, displayName: g.displayName, connected: listed.connected.includes(g.did) })) }
      }),
      ...routes
    });
    return { calls, listed };
  };
  const rowOf = (name: string) => screen.getByText(name, { selector: 'strong' }).closest('li')!;
  const connectFilm = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Film club' }));
    await within(rowOf('Film club')).findByText(WAITING);
  };

  it('waits in its own row', async () => {
    const { calls } = serve();
    render(<FoundGroups />);
    await connectFilm();
    expect(tabs.tabs.opened).toEqual(['/connecting?host=groups.grain.social']);
    expect(tabs.tabs.sent).toEqual([HOST]);
    expect(calls.at(-1)).toEqual({ key: connectKey(film.did), body: {} });
    const row = rowOf('Film club');
    expect(within(row).getByRole('button', { name: 'Open again Film club' })).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Cancel Film club' })).toBeTruthy();
    expect(within(row).queryByRole('button', { name: 'Connect Film club' })).toBeNull();
    expect(row.closest('[aria-live="polite"]')).toBeTruthy();
    // The others still connect.
    expect(button('Connect Band fund').disabled).toBe(false);
    fireEvent.click(button('Connect Band fund'));
    await within(rowOf('Band fund')).findByText(WAITING);
    expect(within(rowOf('Film club')).getByText(WAITING)).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });

  it('opens the host again from the row', async () => {
    serve();
    render(<FoundGroups />);
    await connectFilm();
    fireEvent.click(button('Open again Film club'));
    await waitFor(() => expect(tabs.tabs.sent).toEqual([HOST, HOST]));
    expect(tabs.tabs.opened).toHaveLength(2);
  });

  it('offers a link to the host when the new tab was blocked', async () => {
    serve();
    tabs.tabs.blocked = true;
    render(<FoundGroups />);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Film club' }));
    const link = await within(rowOf('Film club')).findByRole('link', { name: 'Open the group’s host' });
    expect(link.getAttribute('href')).toBe(HOST);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener');
    expect(within(rowOf('Film club')).getByText(/The new tab isn’t open./)).toBeTruthy();
  });

  it('turns to Connected in place', async () => {
    const { listed } = serve();
    render(<FoundGroups />);
    await connectFilm();
    const row = rowOf('Film club');
    const live = row.closest('[aria-live="polite"]');
    listed.connected = [film.did];
    await act(async () => tabs.tell({ group: film.did }));
    await within(row).findByText('Connected');
    expect(row.isConnected).toBe(true);
    expect(within(row).queryByRole('button')).toBeNull();
    expect(row.closest('[aria-live="polite"]')).toBe(live);
    expect(screen.getAllByRole('listitem').map((r) => r.querySelector('strong')!.textContent)).toEqual(['Film club', 'Band fund']);
    expect(screen.getByText('We found 2 of your groups')).toBeTruthy();
  });

  it('stays waiting when the server doesn’t list it as connected', async () => {
    serve();
    render(<FoundGroups />);
    await connectFilm();
    await act(async () => tabs.tell({ group: film.did }));
    await settle();
    expect(within(rowOf('Film club')).getByText(WAITING)).toBeTruthy();
    expect(within(rowOf('Film club')).queryByText('Connected')).toBeNull();
  });

  it.each([
    ['NotAMember', 'You’re not in Film club.', false],
    ['GroupSignIn', 'You didn’t finish signing in to groups.grain.social, so Film club isn’t connected.', true],
    ['GroupNotReady', 'Film club was created, but it isn’t ready yet.', true],
    ['GroupFailed', 'Setting up the group did not work. Try again.', true]
  ])('tells what went wrong in its row: %s', async (problem, text, retry) => {
    const { calls } = serve();
    render(<FoundGroups />);
    await connectFilm();
    await act(async () => tabs.tell({ group: film.did, problem }));
    const row = rowOf('Film club');
    expect(await within(row).findByText(text)).toBeTruthy();
    expect(within(row).getByText(text).closest('[aria-live="polite"]')).toBeTruthy();
    expect(within(row).queryByText(WAITING)).toBeNull();
    expect(button('Connect Band fund').disabled).toBe(false);
    if (!retry) {
      expect(within(row).queryByRole('button', { name: /Try again/ })).toBeNull();
      // Dismissed, it can be connected again.
      fireEvent.click(within(row).getByRole('button', { name: 'Cancel Film club' }));
      expect(within(row).queryByText(text)).toBeNull();
      return expect(button('Connect Film club').disabled).toBe(false);
    }
    fireEvent.click(within(row).getByRole('button', { name: 'Try again Film club' }));
    await within(row).findByText(WAITING);
    expect(calls.filter((c) => c.key === connectKey(film.did)).map((c) => c.body)).toEqual(
      problem === 'GroupNotReady' ? [{}, { setup: true }] : [{}, {}]
    );
  });

  it('tells a connect that failed in its row, and tries again', async () => {
    let fail = true;
    serve({ [connectKey(film.did)]: () => (fail ? failure : { json: { url: HOST } }) });
    render(
      <StrictMode>
        <FoundGroups />
      </StrictMode>
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Film club' }));
    const row = rowOf('Film club');
    expect((await within(row).findByText(WENT_WRONG)).closest('[aria-live="polite"]')).toBeTruthy();
    expect(button('Connect Band fund').disabled).toBe(false);
    fail = false;
    fireEvent.click(within(row).getByRole('button', { name: 'Try again Film club' }));
    expect(await within(row).findByText(WAITING)).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });

  it('Cancel brings Connect back', async () => {
    serve();
    render(<FoundGroups />);
    await connectFilm();
    fireEvent.click(button('Cancel Film club'));
    expect(button('Connect Film club').disabled).toBe(false);
    expect(within(rowOf('Film club')).queryByText(WAITING)).toBeNull();
  });

  it('goes to what replaced a button that is gone', async () => {
    serve();
    render(<FoundGroups />);
    const connect = await screen.findByRole('button', { name: 'Connect Film club' });
    connect.focus();
    fireEvent.click(connect);
    await focusOn(() => button('Open again Film club'));
    button('Cancel Film club').focus();
    fireEvent.click(button('Cancel Film club'));
    await focusOn(() => button('Connect Film club'));
  });

  it('leaves the focus alone after a click on a row’s text', async () => {
    const { listed } = serve();
    render(<FoundGroups />);
    await connectFilm();
    // The person clicks the row's text, then the empty page.
    fireEvent.click(screen.getByText('Film club', { selector: 'strong' }));
    act(() => (document.activeElement as HTMLElement).blur());
    await settle();
    expect(document.activeElement).toBe(document.body);
    listed.connected = [film.did];
    await act(async () => tabs.tell({ group: film.did }));
    await within(rowOf('Film club')).findByText('Connected');
    runEffects();
    expect(document.activeElement).toBe(document.body);
  });

  it('stays on anything else', async () => {
    const { listed } = serve();
    render(<FoundGroups />);
    const other = await screen.findByRole('button', { name: 'Connect Band fund' });
    other.focus();
    // Pressed without taking the focus, as Safari does.
    fireEvent.click(button('Connect Film club'));
    await within(rowOf('Film club')).findByText(WAITING);
    runEffects();
    expect(document.activeElement).toBe(other);
    listed.connected = [film.did];
    await act(async () => tabs.tell({ group: film.did }));
    await within(rowOf('Film club')).findByText('Connected');
    runEffects();
    expect(document.activeElement).toBe(other);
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
    render(<FoundList groups={[film, band]} connected={[ski]} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('strong')!.textContent)).toEqual(['Ski trip', 'Film club', 'Band fund']);
    expect(within(rows[0]!).getByText('Connected')).toBeTruthy();
    expect(within(rows[0]!).queryByRole('button')).toBeNull();
    expect(within(rows[1]!).queryByText('Connected')).toBeNull();
    expect(button('Connect Film club')).toBeTruthy();
  });

  it('shows 5 groups to connect however many are connected', () => {
    render(<FoundList groups={many(6)} connected={[{ did: film.did, displayName: 'Film club' }]} />);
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

describe('on Manage groups', () => {
  it('shows groups while the search is still running', async () => {
    mockApi({
      'GET /api/groups': { json: { groups: [{ did: 'did:plc:flat', displayName: 'Flatmates', connected: true }] } },
      [SEARCH]: search('on'),
      [FOUND]: found([film])
    });
    const release = hold('/api/found-groups');
    render(<ManageGroups />);
    const row = await screen.findByText('Flatmates');
    const looking = await screen.findByText('Looking for your groups…');
    expect(looking.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    release();
    expect(await screen.findByText('Film club')).toBeTruthy();
  });

  it('leaves the focus where the person moved it while saving', async () => {
    mockApi({ [SEARCH]: search('ask'), [CHOOSE]: search('on'), [FOUND]: found([film]) });
    render(<ManageGroups />);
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
    render(<ManageGroups />);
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
