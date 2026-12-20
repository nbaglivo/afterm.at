import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { monthStart } from './look.ts';
import { memoryStorage, mockApi } from './test-util.ts';
import { type Returned, type Step, readReturned, welcomeSteps } from './Welcome.tsx';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const trip = { did: 'did:plc:trip0000000000000000000', displayName: 'Trip', connected: true };
const summaryKey = `GET /api/summary?since=${encodeURIComponent(monthStart())}`;
const invite = { group: { did: 'did:plc:other', displayName: 'Hikers' }, createdAt: '' };
const film = { did: 'did:plc:film', displayName: 'Film club', host: 'groups.grain.social' };
const band = { did: 'did:plc:band', displayName: 'Band fund', host: 'grp.zeens.social' };
const ski = { did: 'did:plc:ski', displayName: 'Ski trip', connected: true };
const FIND = 'Find the groups you’re already in';
const SEARCHING = 'Looking for your groups…';
const FOUND_2 = 'We found 2 of your groups';
const INCOMPLETE = 'Some hosts didn’t answer. You can still connect a group with its handle.';
const WENT_WRONG = 'Something went wrong. Try again.';
const failure = { status: 500, json: { error: 'InternalError' } };
const found = (groups: object[], incomplete = false) => ({ json: { search: 'on', groups, incomplete } });
const connectKey = (did: string) => `POST /api/groups/${encodeURIComponent(did)}/connect`;
const lookup = (g: { did: string; displayName: string; host?: string }) => ({
  [`GET /api/group-lookup?q=${encodeURIComponent(g.did)}`]: { json: { host: 'pds.test', isGroup: true, ...g, connected: false } }
});
const assign = vi.fn();
const { showModal, close } = HTMLDialogElement.prototype;

/** Opens the address, as after a full page load. */
const at = (address: string) => {
  window.history.replaceState(null, '', address);
  const { pathname, search, href } = new URL(document.URL);
  vi.stubGlobal('location', { ...window.location, assign, pathname, search, href });
};
/** Goes to a page without a load, as a link or the browser's Back does. */
const visit = (path: string) =>
  act(() => {
    at(path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
/** A new person's answers, unless `extra` says otherwise. */
const mock = (extra: Parameters<typeof mockApi>[0] = {}) =>
  mockApi({
    'GET /api/me': { json: { did: alice, handle: 'alice.test' } },
    'GET /api/groups': { json: { groups: [] } },
    [summaryKey]: { json: { groups: [] } },
    'GET /api/invites': { json: { invites: [] } },
    'GET /api/welcome': { json: { seen: false } },
    'PUT /api/welcome': { json: { seen: true } },
    'GET /api/group-search': { json: { search: 'ask' } },
    'GET /api/connections': { json: { connections: [] } },
    'GET /api/host': { json: { handleDomain: '.groups.example.com' } },
    'PUT /api/group-search': { json: { search: 'on' } },
    'GET /api/found-groups': found([film, band]),
    ...extra
  });
const dialog = () => screen.findByRole('dialog', { name: 'Welcome' });
const step = (name: string) => screen.findByRole('heading', { level: 3, name });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const marked = (calls: ReturnType<typeof mockApi>) => calls.filter((c) => c.key === 'PUT /api/welcome').length;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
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
/** Home with everything answered and no dialog over it. */
const homeAlone = async () => {
  await screen.findByRole('heading', { name: 'Your groups' });
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
};

beforeEach(() => {
  memoryStorage();
  memoryStorage('sessionStorage');
  at('/');
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.assign(HTMLDialogElement.prototype, { showModal, close });
  assign.mockReset();
});

describe('welcomeSteps', () => {
  const fresh = { seen: false, search: 'ask', assistants: 0, groups: 0, invites: 0, otherReturn: false, returned: null } as const;
  const find: Returned = { step: 'find' };
  const add: Returned = { step: 'add' };
  it.each<[string, Partial<Parameters<typeof welcomeSteps>[0]>, Step[] | null]>([
    ['a new person', {}, ['find', 'add', 'assistant']],
    ['someone with groups', { groups: 2 }, ['find', 'add', 'assistant']],
    ['seen', { seen: true }, null],
    ['an invite waiting', { invites: 1 }, null],
    ['another result to tell', { otherReturn: true }, null],
    ['search on', { search: 'on' }, ['add', 'assistant']],
    ['search off', { search: 'off' }, ['add', 'assistant']],
    ['search unavailable', { search: 'unavailable' }, ['add', 'assistant']],
    ['an assistant connected', { assistants: 1 }, ['find', 'add']],
    ['only add left, with groups', { search: 'on', assistants: 1, groups: 1 }, null],
    ['only add left, without groups', { search: 'on', assistants: 1 }, ['add']],
    ['back to find with the search on', { search: 'on', returned: find }, ['find', 'add', 'assistant']],
    ['back to add when only that is left', { search: 'on', assistants: 1, groups: 1, returned: add }, ['add']],
    ['back with an invite waiting', { invites: 1, returned: find }, ['find', 'add', 'assistant']],
    ['back with another result', { otherReturn: true, returned: add }, ['find', 'add', 'assistant']],
    ['back when seen', { seen: true, returned: find }, null]
  ])('%s', (_, given, steps) => {
    expect(welcomeSteps({ ...fresh, ...given })).toEqual(steps);
  });
});

describe('the welcome dialog', () => {
  it('opens over Home once everything is known', async () => {
    mock();
    const answer = hold('/api/connections');
    render(<App />);
    await screen.findByRole('heading', { name: 'Nothing to split yet' });
    await homeAlone();
    answer();
    const steps = within(await dialog()).getAllByRole('listitem');
    expect(steps.map((s) => s.textContent)).toEqual(['1Find your groups', '2Add a group', '3Use an assistant']);
    expect(await step(FIND)).toBeTruthy();
  });

  it.each(['/api/welcome', '/api/group-search', '/api/connections', '/api/groups', '/api/invites'])(
    'stays closed when any of it fails to load: %s',
    async (path) => {
      const calls = mock({ [`GET ${path}`]: { status: 500, json: { error: 'Boom', message: 'It broke' } } });
      render(<App />);
      await homeAlone();
      expect(calls.some((c) => c.key === `GET ${path}`)).toBe(true);
      // Home tells only what it told before: that the groups didn't load.
      expect(screen.queryAllByText('It broke')).toHaveLength(path === '/api/groups' ? 1 : 0);
      expect(marked(calls)).toBe(0);
    }
  );

  it('stays closed when Home is left before everything is known', async () => {
    const calls = mock();
    const answer = hold('/api/connections');
    render(<App />);
    await screen.findByRole('heading', { name: 'Nothing to split yet' });
    visit('/groups');
    await screen.findByRole('heading', { level: 1, name: 'Manage groups' });
    answer();
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(marked(calls)).toBe(0);
    visit('/');
    expect(await dialog()).toBeTruthy();
    expect(marked(calls)).toBe(0);
  });

  it('opens once under StrictMode, without marking it seen', async () => {
    // Like a browser, which tells the close later: by then the second effect has opened it again.
    HTMLDialogElement.prototype.close = function () {
      if (!this.open) return;
      this.open = false;
      setTimeout(() => act(() => void this.dispatchEvent(new Event('close'))));
    };
    const calls = mock();
    render(
      <StrictMode>
        <App />
      </StrictMode>
    );
    expect(((await dialog()) as HTMLDialogElement).open).toBe(true);
    await settle();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(marked(calls)).toBe(0);
    press('Close');
    await homeAlone();
    expect(marked(calls)).toBe(1);
  });

  it('skips every step', async () => {
    const calls = mock();
    sessionStorage.setItem('afterm.welcomeAdded', JSON.stringify([{ did: trip.did, step: 'add' }]));
    render(<App />);
    await step(FIND);
    press('Skip');
    await step('Add a group');
    press('Skip');
    await step('Add expenses by just saying so');
    expect(marked(calls)).toBe(0);
    press('Skip');
    await homeAlone();
    expect(marked(calls)).toBe(1);
    expect(sessionStorage.getItem('afterm.welcomeAdded')).toBeNull();
  });

  it.each([
    ['the button', () => press('Close')],
    // What the browser does on Escape.
    ['Escape', () => act(() => screen.getByRole<HTMLDialogElement>('dialog').close())]
  ])('closes with the button and with Escape: %s', async (_, close) => {
    const calls = mock();
    render(<App />);
    fireEvent.click(await dialog());
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(marked(calls)).toBe(0);
    close();
    await homeAlone();
    expect(marked(calls)).toBe(1);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Your groups' }));
  });

  it('closes even when marking fails', async () => {
    const calls = mock({ 'PUT /api/welcome': { status: 500, json: { error: 'Boom', message: 'It broke' } } });
    render(<App />);
    await dialog();
    press('Close');
    await homeAlone();
    expect(marked(calls)).toBe(1);
    expect(screen.queryByText('It broke')).toBeNull();
  });

  it('opens a step from the list, and goes on from there', async () => {
    mock();
    render(<App />);
    await dialog();
    press('Add a group');
    expect(await step('Add a group')).toBeTruthy();
    expect(screen.getByRole('button', { current: 'step' }).textContent).toContain('Add a group');
    press('Skip');
    expect(await step('Add expenses by just saying so')).toBeTruthy();
  });

  it('opens the assistant guide in a new tab', async () => {
    const calls = mock();
    render(<App />);
    await dialog();
    press('Use an assistant');
    const guide = screen.getByRole('link', { name: 'Show me how' });
    expect(guide.getAttribute('href')).toBe('/assistants');
    expect(guide.getAttribute('target')).toBe('_blank');
    // jsdom can't open a tab.
    guide.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(guide);
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull();
    expect(marked(calls)).toBe(0);
    // Looking at another step doesn't forget it.
    press('Add a group');
    press('Use an assistant');
    press('Done');
    await homeAlone();
    expect(marked(calls)).toBe(1);
  });

  it('moves the focus to each step’s title', async () => {
    mock();
    render(<App />);
    const first = await step(FIND);
    expect(document.activeElement).toBe(first);
    press('Skip');
    expect(document.activeElement).toBe(await step('Add a group'));
    press('Use an assistant');
    expect(document.activeElement).toBe(await step('Add expenses by just saying so'));
  });
});

/** Home as it loads after a group's host sent the browser back. */
const comeBack = (query: string, did: string | null, added: object[] = []) => {
  if (did) sessionStorage.setItem('afterm.connecting', did);
  if (added.length) sessionStorage.setItem('afterm.welcomeAdded', JSON.stringify(added));
  at(`/?${query}`);
};
const posts = (calls: ReturnType<typeof mock>) => calls.filter((c) => c.key.startsWith('POST'));
const searches = (calls: ReturnType<typeof mock>) => calls.filter((c) => c.key === 'GET /api/found-groups').length;
const railItem = (name: string) => within(screen.getByRole('list', { name: 'Welcome' })).getByText(name).closest('button')!;
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const live = (text: string) => screen.getByText(text).closest('[aria-live="polite"]');

describe('finding groups in the dialog', () => {
  it('asks no host before the press', async () => {
    const calls = mock();
    render(<App />);
    await step(FIND);
    expect(screen.getByText(/Each host will see your account’s address/)).toBeTruthy();
    press('Skip');
    await step('Add a group');
    await settle();
    expect(screen.queryByText(SEARCHING)).toBeNull();
    press('Skip');
    press('Skip');
    await homeAlone();
    expect(calls.map((c) => c.key)).not.toContain('PUT /api/group-search');
    expect(searches(calls)).toBe(0);
  });

  it('asks no host for a step it leaves out', async () => {
    const calls = mock({ 'GET /api/group-search': { json: { search: 'on' } } });
    render(<App />);
    await step('Add a group');
    await settle();
    expect(searches(calls)).toBe(0);
  });

  it('turns into the search, then the result', async () => {
    const calls = mock();
    render(<App />);
    const region = (await step(FIND)).closest('[aria-live="polite"]');
    expect(region).toBeTruthy();
    const release = hold('/api/found-groups');
    press('Find my groups');
    const title = await step(SEARCHING);
    expect(title.closest('[aria-live="polite"]')).toBe(region);
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(screen.getByText('We’re asking the other hosts. This can take up to 15 seconds.')).toBeTruthy();
    expect(railItem('Find your groups').querySelector('.spinner')).toBeTruthy();
    // The button that will say Continue keeps the focus when it does.
    const onwards = screen.getByRole('button', { name: 'Keep going while we look' });
    onwards.focus();
    release();
    expect((await step(FOUND_2)).closest('[aria-live="polite"]')).toBe(region);
    expect(document.activeElement).toBe(onwards);
    expect(onwards.textContent).toBe('Continue');
    expect(railItem('Find your groups').querySelector('.spinner')).toBeNull();
    expect(railItem('Find your groups').querySelector('svg')).toBeTruthy();
    expect(screen.getByText('on groups.grain.social')).toBeTruthy();
    expect(calls.find((c) => c.key === 'PUT /api/group-search')!.body).toEqual({ on: true });
    press('Continue');
    expect(await step('Add a group')).toBeTruthy();
    // Nothing was missed, so the next step doesn't repeat it.
    expect(screen.queryByText(FOUND_2)).toBeNull();
  });

  it('says when nothing was found', async () => {
    mock({ 'GET /api/found-groups': found([]) });
    render(<App />);
    await step(FIND);
    press('Find my groups');
    expect(await step('No other groups found')).toBeTruthy();
    expect(screen.getByText('You can start one, or connect one with its handle, in the next step.')).toBeTruthy();
    expect(screen.queryByText(INCOMPLETE)).toBeNull();
    press('Continue');
    expect(await step('Add a group')).toBeTruthy();
  });

  it.each([
    ['with groups', [film], 'We found 1 of your groups'],
    ['with none', [], 'No other groups found']
  ])('says when some hosts did not answer: %s', async (_, groups, title) => {
    mock({ 'GET /api/found-groups': found(groups, true) });
    render(<App />);
    await step(FIND);
    press('Find my groups');
    expect(await step(title)).toBeTruthy();
    expect(live(INCOMPLETE)).toBeTruthy();
  });

  it('says when the search failed', async () => {
    let fail = true;
    mock({ 'GET /api/found-groups': () => (fail ? failure : found([film, band])) });
    render(<App />);
    await step(FIND);
    press('Find my groups');
    await screen.findByText(WENT_WRONG);
    expect(live(WENT_WRONG)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
    expect(railItem('Find your groups').textContent).toBe('1Find your groups');
    fail = false;
    press('Try again');
    const title = await step(FOUND_2);
    expect(screen.queryByText(WENT_WRONG)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  it('keeps the offer when saving fails', async () => {
    const calls = mock({ 'PUT /api/group-search': failure });
    render(<App />);
    await step(FIND);
    press('Find my groups');
    // Like a browser, where a disabled button loses the focus.
    act(() => (document.activeElement as HTMLElement).blur());
    await screen.findByText(WENT_WRONG);
    expect(live(WENT_WRONG)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Find my groups' })));
    expect(searches(calls)).toBe(0);
  });

  it('keeps searching after moving on', async () => {
    const calls = mock();
    render(<App />);
    await step(FIND);
    const release = hold('/api/found-groups');
    press('Find my groups');
    await step(SEARCHING);
    press('Keep going while we look');
    const title = await step('Add a group');
    expect(screen.getByText(SEARCHING, { selector: 'strong' })).toBeTruthy();
    release();
    const card = await screen.findByRole('button', { name: new RegExp(FOUND_2) });
    expect(document.activeElement).toBe(title);
    expect(screen.getAllByText(FOUND_2).some((e) => e.closest('[aria-live="polite"]'))).toBe(true);
    fireEvent.click(card);
    expect(await step(FOUND_2)).toBeTruthy();
    expect(screen.getByText('Film club')).toBeTruthy();
    expect(searches(calls)).toBe(1);
  });

  it('shows the search in the next step when left before the yes was saved', async () => {
    mock();
    render(<App />);
    await step(FIND);
    const release = hold('/api/group-search');
    press('Find my groups');
    press('Skip');
    await step('Add a group');
    release();
    expect(await screen.findByRole('button', { name: new RegExp(FOUND_2) })).toBeTruthy();
  });

  it('tells when the yes could not be saved after moving on, and saves it again', async () => {
    let fail = true;
    const calls = mock({ 'PUT /api/group-search': () => (fail ? failure : { json: { search: 'on' } }) });
    render(<App />);
    await step(FIND);
    const release = hold('/api/group-search');
    press('Find my groups');
    press('Skip');
    await step('Add a group');
    release();
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getAllByText(WENT_WRONG).some((e) => e.closest('[aria-live="polite"]'))).toBe(true);
    expect(searches(calls)).toBe(0);
    fail = false;
    press('Try again');
    expect(document.activeElement).toBe(await step('Add a group'));
    expect(await screen.findByRole('button', { name: new RegExp(FOUND_2) })).toBeTruthy();
    expect(calls.filter((c) => c.key === 'PUT /api/group-search')).toHaveLength(2);
  });

  it('tells a search that failed after moving on', async () => {
    let fail = true;
    mock({ 'GET /api/found-groups': () => (fail ? failure : found([film, band])) });
    render(<App />);
    await step(FIND);
    const release = hold('/api/found-groups');
    press('Find my groups');
    await step(SEARCHING);
    press('Keep going while we look');
    release();
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getAllByText(WENT_WRONG).some((e) => e.closest('[aria-live="polite"]'))).toBe(true);
    fail = false;
    press('Try again');
    expect(document.activeElement).toBe(await step('Add a group'));
    expect(await screen.findByRole('button', { name: new RegExp(FOUND_2) })).toBeTruthy();
  });

  it('connects from the list', async () => {
    const calls = mock({ [connectKey(film.did)]: { json: { url: 'https://groups.grain.social/authorize' } } });
    render(<App />);
    await step(FIND);
    press('Find my groups');
    await step(FOUND_2);
    press('Connect Film club');
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://groups.grain.social/authorize'));
    expect(posts(calls)).toEqual([{ key: connectKey(film.did), body: { from: 'welcome-find' } }]);
    expect(sessionStorage.getItem('afterm.connecting')).toBe(film.did);
    expect(marked(calls)).toBe(0);
  });

  it.each([
    ['answers', { json: { url: 'https://groups.grain.social/authorize' } }],
    ['fails', failure]
  ])('doesn’t leave for a host once closed, when the connect %s late', async (_, answer) => {
    mock({ [connectKey(film.did)]: answer });
    render(<App />);
    await step(FIND);
    press('Find my groups');
    await step(FOUND_2);
    const release = hold(`/api/groups/${encodeURIComponent(film.did)}/connect`);
    press('Connect Film club');
    expect(sessionStorage.getItem('afterm.connecting')).toBe(film.did);
    press('Close');
    release();
    await settle();
    expect(assign).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('afterm.connecting')).toBeNull();
  });

  it('leaves another group on its way alone when one that was closed answers', async () => {
    mock({ [connectKey(film.did)]: { json: { url: 'https://groups.grain.social/authorize' } } });
    render(<App />);
    await step(FIND);
    press('Find my groups');
    await step(FOUND_2);
    const release = hold(`/api/groups/${encodeURIComponent(film.did)}/connect`);
    press('Connect Film club');
    press('Close');
    sessionStorage.setItem('afterm.connecting', band.did);
    release();
    await settle();
    expect(sessionStorage.getItem('afterm.connecting')).toBe(band.did);
  });

  it('still leaves for the host of a group being created once closed', async () => {
    mock({ 'POST /api/groups': { json: { group: ski.did, url: 'https://pds.test/create' } } });
    render(<App />);
    await step(FIND);
    press('Add a group');
    press('Start a new group');
    type('Group name', 'Ski trip');
    const release = hold('/api/groups');
    press('Create a group');
    press('Close');
    release();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/create'));
  });

  it('marks every group connected here', async () => {
    comeBack(`welcome=find&connected=${band.did}`, band.did, [
      { did: film.did, step: 'find' },
      { did: 'did:plc:gone', step: 'find' },
      { did: ski.did, step: 'add' }
    ]);
    mock({
      'GET /api/group-search': { json: { search: 'on' } },
      'GET /api/groups': { json: { groups: [{ ...film, connected: true }, { ...band, connected: true }, ski] } },
      'GET /api/found-groups': found([trip])
    });
    render(<App />);
    expect(await step('We found 3 of your groups')).toBeTruthy();
    const rows = within(screen.getByRole('list', { name: '' })).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/Film club.*Connected$/),
      expect.stringMatching(/Band fund.*Connected$/),
      expect.stringMatching(/Trip.*Connect$/)
    ]);
    expect(JSON.parse(sessionStorage.getItem('afterm.welcomeAdded')!)).toContainEqual({ did: band.did, step: 'find' });
  });
});

describe('adding groups in the dialog', () => {
  const toAdd = async () => {
    render(<App />);
    await step(FIND);
    press('Skip');
    await step('Add a group');
  };

  it('shows the form in the dialog', async () => {
    mock();
    await toAdd();
    const address = document.URL;
    press('Start a new group');
    const title = await step('Start a new group');
    expect(document.activeElement).toBe(title);
    expect(screen.getByLabelText('Group name')).toBeTruthy();
    expect(screen.getByLabelText(/^Handle/)).toBeTruthy();
    expect(screen.getByText('You’ll approve it on the group’s host, then come back here.')).toBeTruthy();
    expect(document.URL).toBe(address);
    press('Back');
    expect(document.activeElement).toBe(await step('Add a group'));
    press('Connect a group');
    expect(await step('Connect a group')).toBeTruthy();
    expect(screen.getByLabelText('Its handle or a link to it')).toBeTruthy();
    press('Back');
    expect(screen.getByRole('button', { name: 'Start a new group' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect a group' })).toBeTruthy();
  });

  it('offers no way out of the dialog for a group already connected', async () => {
    mock({
      'GET /api/group-lookup?q=ski.test': { json: { ...ski, host: 'pds.test', isGroup: true } }
    });
    await toAdd();
    press('Connect a group');
    type('Its handle or a link to it', 'ski.test');
    expect(await screen.findByText('Already in your groups')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Open' })).toBeNull();
  });

  it('starts a group and comes back', async () => {
    const calls = mock({ 'POST /api/groups': { json: { group: ski.did, url: 'https://pds.test/authorize' } } });
    await toAdd();
    press('Start a new group');
    type('Group name', 'Ski trip');
    press('Create a group');
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/authorize'));
    expect(posts(calls)[0]!.body).toEqual({ name: 'Ski trip', handle: 'ski-trip', from: 'welcome-add' });
    expect(marked(calls)).toBe(0);
    cleanup();

    comeBack(`welcome=add&connected=${ski.did}`, null);
    mock({ 'GET /api/groups': { json: { groups: [ski] } } });
    render(<App />);
    const title = await step('Add another group?');
    expect(screen.getByText('Ski trip is ready')).toBeTruthy();
    // Read with the title, which has the focus.
    expect(document.getElementById(title.getAttribute('aria-describedby')!)!.textContent).toContain('Ski trip is ready');
    expect(screen.getByRole('button', { name: 'Start a new group' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect a group' })).toBeTruthy();
    expect(railItem('Add a group').querySelector('svg')).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem('afterm.welcomeAdded')!)).toEqual([{ did: ski.did, step: 'add' }]);
    press('Continue');
    expect(await step('Add expenses by just saying so')).toBeTruthy();
  });

  it('says a group is ready without a name it doesn’t know, and Done on the last step', async () => {
    comeBack(`welcome=add&connected=${ski.did}`, ski.did);
    const calls = mock({ 'GET /api/connections': { json: { connections: [{ id: '1' }] } } });
    render(<App />);
    expect(await screen.findByText('Your group is ready')).toBeTruthy();
    expect(document.body.textContent).not.toContain(ski.did);
    press('Done');
    await homeAlone();
    expect(marked(calls)).toBe(1);
  });

  it('retries a new group that was not approved', async () => {
    comeBack(`welcome=add&error=groupNotReady&group=${ski.did}`, ski.did);
    const calls = mock({ ...lookup(ski), [connectKey(ski.did)]: { json: { url: 'https://pds.test/authorize' } } });
    render(<App />);
    expect(await step('Connect a group')).toBeTruthy();
    expect(await screen.findByText('Ski trip was created, but it isn’t ready yet.')).toBeTruthy();
    press('Try again');
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/authorize'));
    expect(posts(calls)).toEqual([{ key: connectKey(ski.did), body: { from: 'welcome-add', setup: true } }]);
  });

  it.each([
    ['find', 'groupSignIn', 'You didn’t finish signing in to groups.grain.social, so Film club isn’t connected.'],
    ['find', 'notMember', 'You’re not in Film club.'],
    ['add', 'groupSignIn', 'You didn’t finish signing in to groups.grain.social, so Film club isn’t connected.'],
    ['add', 'notMember', 'You’re not in Film club.']
  ])('tells a cancelled sign-in and a group you’re not in: %s %s', async (from, code, text) => {
    comeBack(`welcome=${from}&error=${code}&group=${film.did}`, film.did);
    const calls = mock({
      ...lookup(film),
      'GET /api/group-search': { json: { search: 'on' } },
      [connectKey(film.did)]: { json: { url: 'https://groups.grain.social/authorize' } }
    });
    render(<App />);
    expect(await step(from === 'find' ? FOUND_2 : 'Connect a group')).toBeTruthy();
    expect(await screen.findByText(text)).toBeTruthy();
    expect(live(text)).toBeTruthy();
    if (code === 'notMember') return expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    press('Try again');
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(posts(calls)).toEqual([{ key: connectKey(film.did), body: { from: `welcome-${from}` } }]);
  });

  it.each([
    ['find', 'groupSignIn', 'You didn’t finish signing in to the group’s host, so it isn’t connected.'],
    ['add', 'groupNotReady', 'Your new group was created, but it isn’t ready yet.'],
    ['add', 'group', 'Setting up the group did not work. Try again.']
  ])('names no group this tab did not send: %s %s', async (from, code, text) => {
    comeBack(`welcome=${from}&error=${code}&group=did:web:evil.example&connected=did:web:evil.example`, trip.did);
    const calls = mock({ 'GET /api/group-search': { json: { search: 'on' } } });
    render(<App />);
    expect(await screen.findByText(text)).toBeTruthy();
    if (from === 'add') expect(await step('Add a group')).toBeTruthy();
    await settle();
    expect(document.body.textContent).not.toContain('evil.example');
    expect(calls.some((c) => c.key.includes('group-lookup'))).toBe(false);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(sessionStorage.getItem('afterm.welcomeAdded')).toBeNull();
  });

  it('keeps what is typed when the search ends', async () => {
    mock();
    render(<App />);
    await step(FIND);
    const release = hold('/api/found-groups');
    press('Find my groups');
    await step(SEARCHING);
    press('Keep going while we look');
    await step('Add a group');
    press('Start a new group');
    type('Group name', 'Ski trip');
    const name = screen.getByLabelText('Group name') as HTMLInputElement;
    name.focus();
    release();
    // Told out of sight, as the form has no room for the card.
    await screen.findByText(FOUND_2);
    expect(live(FOUND_2)).toBeTruthy();
    expect(screen.getByLabelText('Group name')).toBe(name);
    expect(name.value).toBe('Ski trip');
    expect(document.activeElement).toBe(name);
  });

  it('works again after going back, without creating the group twice', async () => {
    const calls = mock({
      'POST /api/groups': { json: { group: ski.did, url: 'https://pds.test/create' } },
      [connectKey(ski.did)]: { json: { url: 'https://pds.test/authorize' } }
    });
    await toAdd();
    press('Start a new group');
    type('Group name', 'Ski trip');
    press('Create a group');
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/create'));
    act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));
    const text = screen.getByText('Ski trip was created, but it isn’t ready yet.');
    expect(document.activeElement!.contains(text)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
    press('Try again');
    await waitFor(() => expect(assign).toHaveBeenLastCalledWith('https://pds.test/authorize'));
    expect(posts(calls)).toEqual([
      { key: 'POST /api/groups', body: { name: 'Ski trip', handle: 'ski-trip', from: 'welcome-add' } },
      { key: connectKey(ski.did), body: { from: 'welcome-add', setup: true } }
    ]);
    // Leaving it is the way to start another one on purpose.
    press('Back');
    await step('Start a new group');
    expect((screen.getByLabelText('Group name') as HTMLInputElement).value).toBe('');
    press('Back');
    await step('Add a group');
    press('Start a new group');
    expect((screen.getByLabelText('Group name') as HTMLInputElement).value).toBe('');
  });

  const CREATED = 'afterm.createdGroup';
  const created = (from = 'welcome-add') =>
    sessionStorage.setItem(CREATED, JSON.stringify({ did: ski.did, name: 'Ski trip', from }));
  const notReady = 'Ski trip was created, but it isn’t ready yet.';

  it('offers to finish a group it created after a reload, without creating it twice', async () => {
    const answers = {
      'POST /api/groups': { json: { group: ski.did, url: 'https://pds.test/create' } },
      [connectKey(ski.did)]: { json: { url: 'https://pds.test/authorize' } }
    };
    mock(answers);
    await toAdd();
    press('Start a new group');
    type('Group name', 'Ski trip');
    press('Create a group');
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/create'));
    cleanup();

    // All that is left is the add step, and the new group is listed by now.
    const calls = mock({
      ...answers,
      'GET /api/group-search': { json: { search: 'on' } },
      'GET /api/connections': { json: { connections: [{ id: '1' }] } },
      'GET /api/invites': { json: { invites: [invite] } },
      'GET /api/groups': { json: { groups: [{ ...ski, connected: false }] } }
    });
    render(<App />);
    await step('Start a new group');
    expect(screen.getByText(notReady)).toBeTruthy();
    press('Try again');
    await waitFor(() => expect(assign).toHaveBeenLastCalledWith('https://pds.test/authorize'));
    expect(posts(calls)).toEqual([{ key: connectKey(ski.did), body: { from: 'welcome-add', setup: true } }]);
    cleanup();

    comeBack(`welcome=add&connected=${ski.did}`, null);
    mock({ 'GET /api/groups': { json: { groups: [ski] } } });
    render(<App />);
    expect(await screen.findByText('Ski trip is ready')).toBeTruthy();
    expect(sessionStorage.getItem(CREATED)).toBeNull();
  });

  it('opens there after an error that names no group, which Home tells', async () => {
    created();
    at('/?error=group');
    mock();
    render(<App />);
    await step('Start a new group');
    expect(screen.getByText(notReady)).toBeTruthy();
    expect(screen.getByText('Setting up the group did not work. Try again.')).toBeTruthy();
  });

  it.each([
    ['started elsewhere', 'groups', { ...ski, connected: false }],
    ['already connected', 'welcome-add', ski]
  ])('opens as usual for a group %s', async (_, from, group) => {
    created(from);
    mock({ 'GET /api/groups': { json: { groups: [group] } } });
    render(<App />);
    await step(FIND);
    expect(sessionStorage.getItem(CREATED) === null).toBe(group.connected);
  });

  it('stays closed for a group it created once seen', async () => {
    created();
    mock({ 'GET /api/welcome': { json: { seen: true } } });
    render(<App />);
    await homeAlone();
  });

  it.each([
    ['welcome-add', null],
    ['groups', ski.did]
  ])('forgets a group it created when closed, not one started elsewhere: %s', async (from, left) => {
    created(from);
    mock();
    render(<App />);
    await dialog();
    press('Close');
    await homeAlone();
    expect(JSON.parse(sessionStorage.getItem(CREATED) ?? 'null')?.did ?? null).toBe(left);
  });

  it('goes through all of it', async () => {
    const answers = {
      [connectKey(film.did)]: { json: { url: 'https://groups.grain.social/authorize' } },
      'POST /api/groups': { json: { group: ski.did, url: 'https://pds.test/authorize' } }
    };
    let calls = mock(answers);
    render(<App />);
    await step(FIND);
    press('Find my groups');
    await step(FOUND_2);
    press('Connect Film club');
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(marked(calls)).toBe(0);
    cleanup();

    comeBack(`welcome=find&connected=${film.did}`, null);
    const on = { 'GET /api/group-search': { json: { search: 'on' } } };
    const connected = { ...film, connected: true };
    calls = mock({ ...answers, ...on, 'GET /api/groups': { json: { groups: [connected] } }, 'GET /api/found-groups': found([band]) });
    render(<App />);
    await step(FOUND_2);
    expect(screen.getByText('Connected')).toBeTruthy();
    press('Continue');
    await step('Add a group');
    press('Start a new group');
    type('Group name', 'Ski trip');
    press('Create a group');
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(2));
    expect(marked(calls)).toBe(0);
    cleanup();

    comeBack(`welcome=add&connected=${ski.did}`, null);
    calls = mock({ ...on, 'GET /api/groups': { json: { groups: [connected, ski] } } });
    render(<App />);
    expect(await screen.findByText('Ski trip is ready')).toBeTruthy();
    press('Continue');
    await step('Add expenses by just saying so');
    const guide = screen.getByRole('link', { name: 'Show me how' });
    guide.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(guide);
    press('Done');
    await homeAlone();
    expect(marked(calls)).toBe(1);
    expect(screen.getByText('Ski trip', { selector: '.group-card-name' })).toBeTruthy();
    expect(screen.getByText('Film club', { selector: '.group-card-name' })).toBeTruthy();
  });
});

describe('coming back from a group’s host', () => {
  it('opens at the step it was left at, even with an invite', async () => {
    at(`/?welcome=add&connected=${encodeURIComponent(trip.did)}`);
    mock({ 'GET /api/invites': { json: { invites: [invite] } } });
    render(<App />);
    expect(await step('Add a group')).toBeTruthy();
    expect(within(await dialog()).getAllByRole('listitem')).toHaveLength(3);
  });

  it('leaves the error to the dialog, also once it is closed', async () => {
    at(`/?welcome=find&error=groupSignIn&group=${encodeURIComponent(trip.did)}`);
    mock({ 'GET /api/group-search': { json: { search: 'on' } } });
    render(<App />);
    expect(await step(FOUND_2)).toBeTruthy();
    expect(screen.getByText('You didn’t finish signing in to the group’s host, so it isn’t connected.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    press('Close');
    await homeAlone();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['seen', { json: { seen: true } }],
    ['not loaded', { status: 500, json: { error: 'Boom' } }]
  ])('tells the outcome on Home when it doesn’t open: %s', async (_, welcome) => {
    at(`/?welcome=find&error=notMember&group=${encodeURIComponent(trip.did)}`);
    mock({ 'GET /api/welcome': welcome });
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toBe('You are not a member of this group.');
    await homeAlone();
  });

  it('stops waiting after 5 seconds, and tells the outcome on Home', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    try {
      at(`/?welcome=find&error=groupSignIn&group=${encodeURIComponent(trip.did)}`);
      const calls = mock();
      const answer = hold('/api/connections');
      render(<App />);
      await vi.waitFor(async () => {
        await advance(0);
        expect(screen.getByRole('heading', { name: 'Nothing to split yet' })).toBeTruthy();
      });
      await advance(4900);
      expect(screen.queryByRole('alert')).toBeNull();
      await advance(200);
      expect(screen.getByRole('alert').textContent).toBe(
        'You didn’t finish signing in to the group’s host, so it isn’t connected.'
      );
      answer();
      await advance(10);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(marked(calls)).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['/?error=group', '/?welcome=elsewhere&error=group'])('tells another result on Home, with no dialog: %s', async (address) => {
    at(address);
    mock();
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toBe('Setting up the group did not work. Try again.');
    await homeAlone();
    expect(new URL(document.URL).search).toBe('');
  });

  it.each([
    ['connected', `connected=${encodeURIComponent(trip.did)}`, 'Add another group?'],
    ['error', `error=groupNotReady&group=${encodeURIComponent(trip.did)}`, 'Connect a group']
  ])('forgets the return on reload: %s', async (_, query, title) => {
    sessionStorage.setItem('afterm.connecting', trip.did);
    at(`/?welcome=add&${query}`);
    mock();
    render(<App />);
    await step(title);
    expect(new URL(document.URL).search).toBe('');
    expect(sessionStorage.getItem('afterm.connecting')).toBeNull();
    cleanup();
    at(document.URL);
    render(<App />);
    expect(await step(FIND)).toBeTruthy();
  });
});

describe('readReturned', () => {
  const read = (query: string, error: Returned['error'] | null = null) => readReturned(`?${query}`, error);
  beforeEach(() => sessionStorage.setItem('afterm.connecting', trip.did));

  it('keeps the group this tab sent to sign in', () => {
    expect(read(`welcome=find&connected=${trip.did}`)).toEqual({ step: 'find', connected: trip.did });
    expect(read(`welcome=add&error=notMember&group=${trip.did}`, 'NotAMember')).toEqual({
      step: 'add',
      error: 'NotAMember',
      group: trip.did
    });
  });

  it('drops any other group, not the outcome', () => {
    expect(read('welcome=find&connected=did:web:evil.example')).toEqual({ step: 'find' });
    expect(read('welcome=add&error=groupSignIn&group=did:web:evil.example', 'GroupSignIn')).toEqual({
      step: 'add',
      error: 'GroupSignIn'
    });
  });

  it('is nothing without a step it knows', () => {
    expect(read('error=login', 'LoginFailed')).toBeNull();
    expect(read('welcome=assistant')).toBeNull();
  });
});
