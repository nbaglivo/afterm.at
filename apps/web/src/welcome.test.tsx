import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { monthStart } from './look.ts';
import { fakeTabs, memoryStorage, mockApi } from './test-util.ts';
import { createdGroup } from './created-group.ts';
import { type Step, welcomeSteps } from './Welcome.tsx';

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
const WAITING = 'Waiting for you to approve it in the other tab';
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
  const fresh = { seen: false, search: 'ask', assistants: 0, groups: 0, invites: 0, otherReturn: false, unfinished: false } as const;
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
    ['a group created there but not finished', { unfinished: true }, ['find', 'add', 'assistant']],
    ['unfinished when only add is left', { search: 'on', assistants: 1, groups: 1, unfinished: true }, ['add']],
    ['unfinished with an invite waiting', { invites: 1, unfinished: true }, ['find', 'add', 'assistant']],
    ['unfinished with another result', { otherReturn: true, unfinished: true }, ['find', 'add', 'assistant']],
    ['unfinished when seen', { seen: true, unfinished: true }, null]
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

/** /api/groups listing what is in `listed`, which a test changes as groups connect. */
const serve = () => {
  const listed: object[] = [];
  return { listed, route: { 'GET /api/groups': () => ({ json: { groups: listed } }) } };
};
/** What the new tab tells the Afterm tabs. */
const tell = (tabs: ReturnType<typeof fakeTabs>, outcome: { group: string; problem?: string }) =>
  act(async () => tabs.tell(outcome));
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

  it('connects from the list in a new tab, and stays open', async () => {
    const tabs = fakeTabs();
    const calls = mock({ [connectKey(film.did)]: { json: { url: 'https://groups.grain.social/authorize' } } });
    render(<App />);
    await step(FIND);
    press('Find my groups');
    await step(FOUND_2);
    press('Connect Film club');
    expect(await screen.findByText('Waiting for you to approve it in the other tab')).toBeTruthy();
    expect(live('Waiting for you to approve it in the other tab')).toBeTruthy();
    expect(tabs.tabs.sent).toEqual(['https://groups.grain.social/authorize']);
    expect(posts(calls)).toEqual([{ key: connectKey(film.did), body: {} }]);
    expect(assign).not.toHaveBeenCalled();
    expect(await dialog()).toBeTruthy();
    expect(marked(calls)).toBe(0);
  });

  it('marks the groups connected here', async () => {
    const tabs = fakeTabs();
    const { listed, route } = serve();
    const choir = { did: 'did:plc:choir', displayName: 'Choir', host: 'groups.grain.social' };
    mock({
      ...route,
      'GET /api/found-groups': found([film, band, choir]),
      [connectKey(band.did)]: { json: { url: 'https://grp.zeens.social/authorize' } }
    });
    render(<App />);
    await step(FIND);
    press('Find my groups');
    await step('We found 3 of your groups');
    press('Connect Band fund');
    await screen.findByText(WAITING);
    listed.push({ ...band, connected: true });
    await tell(tabs, { group: band.did });
    const rows = () => within(screen.getByRole('list', { name: '' })).getAllByRole('listitem');
    await waitFor(() =>
      expect(rows().map((r) => r.textContent)).toEqual([
        expect.stringMatching(/Film club.*Connect$/),
        expect.stringMatching(/Band fund.*Connected$/),
        expect.stringMatching(/Choir.*Connect$/)
      ])
    );
    expect(live('Connected')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'We found 3 of your groups' })).toBeTruthy();
  });

  it('stays open through it all', async () => {
    const tabs = fakeTabs();
    const { listed, route } = serve();
    const calls = mock({
      ...route,
      [connectKey(film.did)]: { json: { url: 'https://groups.grain.social/authorize' } },
      [connectKey(band.did)]: { json: { url: 'https://grp.zeens.social/authorize' } },
      'POST /api/groups': { json: { group: ski.did, url: 'https://pds.test/authorize' } }
    });
    render(<App />);
    const address = document.URL;
    await step(FIND);
    press('Find my groups');
    await step(FOUND_2);
    press('Connect Film club');
    press('Connect Band fund');
    await waitFor(() => expect(screen.getAllByText(WAITING)).toHaveLength(2));
    expect(tabs.tabs.sent).toEqual(['https://groups.grain.social/authorize', 'https://grp.zeens.social/authorize']);
    listed.push({ ...film, connected: true }, { ...band, connected: true });
    await tell(tabs, { group: film.did });
    await tell(tabs, { group: band.did });
    await waitFor(() => expect(screen.getAllByText('Connected')).toHaveLength(2));
    press('Continue');
    await step('Add a group');
    press('Start a new group');
    type('Group name', 'Ski trip');
    press('Create a group');
    expect(await screen.findByText('Ski trip was created')).toBeTruthy();
    listed.push(ski);
    await tell(tabs, { group: ski.did });
    expect(await step('Add another group?')).toBeTruthy();
    expect(screen.getByText('Ski trip is ready')).toBeTruthy();
    press('Continue');
    await step('Add expenses by just saying so');
    const guide = screen.getByRole('link', { name: 'Show me how' });
    guide.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(guide);
    press('Done');
    await homeAlone();
    expect(marked(calls)).toBe(1);
    for (const name of ['Film club', 'Band fund', 'Ski trip']) {
      expect(screen.getByText(name, { selector: '.group-card-name' })).toBeTruthy();
    }
    expect(document.URL).toBe(address);
    expect(searches(calls)).toBe(1);
    expect(assign).not.toHaveBeenCalled();
    expect(posts(calls).map((c) => c.key)).toEqual([
      connectKey(film.did),
      connectKey(band.did),
      'POST /api/groups'
    ]);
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
    expect(screen.getByText('You’ll approve it on the group’s host, in a new tab.')).toBeTruthy();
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

  /** Starts Ski trip in the add step, and waits until it is created. */
  const startSki = async () => {
    press('Start a new group');
    type('Group name', 'Ski trip');
    press('Create a group');
    await screen.findByText('Ski trip was created');
  };
  const created = { 'POST /api/groups': { json: { group: ski.did, url: 'https://pds.test/create' } } };

  it('says the new group is ready, with Continue', async () => {
    const tabs = fakeTabs();
    const { listed, route } = serve();
    const calls = mock({ ...route, ...created });
    await toAdd();
    await startSki();
    expect(live(WAITING)).toBeTruthy();
    expect(marked(calls)).toBe(0);
    listed.push(ski);
    await tell(tabs, { group: ski.did });
    const title = await step('Add another group?');
    // Read with the title, which has the focus.
    expect(document.activeElement).toBe(title);
    expect(document.getElementById(title.getAttribute('aria-describedby')!)!.textContent).toContain('Ski trip is ready');
    expect(live('Ski trip is ready')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start a new group' })).toBeTruthy();
    expect(railItem('Add a group').querySelector('svg')).toBeTruthy();
    press('Continue');
    expect(await step('Add expenses by just saying so')).toBeTruthy();
  });

  it('doesn’t move the person back when the new group is ready', async () => {
    const tabs = fakeTabs();
    const { listed, route } = serve();
    mock({ ...route, ...created });
    await toAdd();
    await startSki();
    press('Use an assistant');
    const there = await step('Add expenses by just saying so');
    listed.push(ski);
    await tell(tabs, { group: ski.did });
    await settle();
    expect(screen.getByRole('heading', { level: 3 })).toBe(there);
    expect(document.activeElement).toBe(there);
    press('Add a group');
    expect(await step('Add another group?')).toBeTruthy();
    expect(screen.getByText('Ski trip is ready')).toBeTruthy();
  });

  it('says a group connected there is ready, without a name the server doesn’t give, and Done on the last step', async () => {
    const tabs = fakeTabs();
    const { listed, route } = serve();
    const calls = mock({
      ...route,
      ...lookup(film),
      'GET /api/connections': { json: { connections: [{ id: '1' }] } },
      [connectKey(film.did)]: { json: { url: 'https://groups.grain.social/authorize' } }
    });
    await toAdd();
    press('Connect a group');
    type('Its handle or a link to it', film.did);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
    await screen.findByText(WAITING);
    listed.push({ did: film.did, connected: true });
    await tell(tabs, { group: film.did });
    expect(await screen.findByText('Connected')).toBeTruthy();
    expect((screen.getByLabelText('Its handle or a link to it') as HTMLInputElement).value).toBe(film.did);
    press('Back');
    expect(await screen.findByText('Your group is ready')).toBeTruthy();
    expect(screen.getByRole('dialog').textContent).not.toContain(film.did);
    press('Done');
    await homeAlone();
    expect(marked(calls)).toBe(1);
  });

  it('says a group connected there is ready, also once its form was left', async () => {
    const tabs = fakeTabs();
    const { listed, route } = serve();
    mock({ ...route, ...lookup(film), [connectKey(film.did)]: { json: { url: 'https://groups.grain.social/authorize' } } });
    await toAdd();
    press('Connect a group');
    type('Its handle or a link to it', film.did);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
    await screen.findByText(WAITING);
    press('Back');
    await step('Add a group');
    listed.push({ ...film, connected: true });
    await tell(tabs, { group: film.did });
    expect(await step('Add another group?')).toBeTruthy();
    expect(live('Film club is ready')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
  });

  it('says nothing of a new group let go with Back', async () => {
    const tabs = fakeTabs();
    const { listed, route } = serve();
    mock({ ...route, ...created });
    await toAdd();
    await startSki();
    press('Back');
    listed.push(ski);
    await tell(tabs, { group: ski.did });
    await settle();
    expect(screen.getByRole('heading', { level: 3, name: 'Start a new group' })).toBeTruthy();
    expect(screen.queryByText('Ski trip is ready')).toBeNull();
    press('Back');
    expect(await step('Add a group')).toBeTruthy();
    expect(screen.queryByText('Ski trip is ready')).toBeNull();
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

  it('keeps what is typed in one form when another group connects', async () => {
    const tabs = fakeTabs();
    const { listed, route } = serve();
    mock({ ...route, [connectKey(film.did)]: { json: { url: 'https://groups.grain.social/authorize' } } });
    render(<App />);
    await step(FIND);
    press('Find my groups');
    await step(FOUND_2);
    press('Connect Film club');
    await screen.findByText(WAITING);
    press('Continue');
    await step('Add a group');
    press('Start a new group');
    type('Group name', 'Ski trip');
    const name = screen.getByLabelText('Group name') as HTMLInputElement;
    name.focus();
    listed.push({ ...film, connected: true });
    await tell(tabs, { group: film.did });
    await waitFor(() => expect(screen.getByText('Film club', { selector: '.group-card-name' })).toBeTruthy());
    expect(screen.getByRole('heading', { level: 3, name: 'Start a new group' })).toBeTruthy();
    expect(screen.getByLabelText('Group name')).toBe(name);
    expect(name.value).toBe('Ski trip');
    expect(document.activeElement).toBe(name);
  });

  it('closing it while a group waits', async () => {
    const tabs = fakeTabs();
    const { listed, route } = serve();
    const calls = mock({ ...route, ...created });
    await toAdd();
    await startSki();
    press('Close');
    await homeAlone();
    expect(marked(calls)).toBe(1);
    // Not finished: kept, so it is never created again.
    expect(createdGroup.list().map((g) => g.did)).toEqual([ski.did]);
    listed.push(ski);
    await tell(tabs, { group: ski.did });
    expect(await screen.findByText('Ski trip', { selector: '.group-card-name' })).toBeTruthy();
    expect(createdGroup.list()).toEqual([]);
  });

  const notReady = 'Ski trip was created, but it isn’t ready yet.';

  it('opens at the add step for a group created but not finished, after a reload', async () => {
    fakeTabs();
    const answers = { ...created, [connectKey(ski.did)]: { json: { url: 'https://pds.test/authorize' } } };
    const calls = mock(answers);
    await toAdd();
    await startSki();
    cleanup();

    // All that is left is the add step, with an invite waiting.
    const again = mock({
      ...answers,
      'GET /api/group-search': { json: { search: 'on' } },
      'GET /api/connections': { json: { connections: [{ id: '1' }] } },
      'GET /api/invites': { json: { invites: [invite] } },
      'GET /api/groups': { json: { groups: [{ ...ski, connected: false }] } }
    });
    render(<App />);
    expect(await step('Start a new group')).toBeTruthy();
    expect(await screen.findByText(notReady)).toBeTruthy();
    press('Try again');
    await screen.findByText(WAITING);
    expect(posts([...calls, ...again])).toEqual([
      { key: 'POST /api/groups', body: { name: 'Ski trip', handle: 'ski-trip' } },
      { key: connectKey(ski.did), body: { setup: true } }
    ]);
  });

  it('opens as usual for a group started elsewhere', async () => {
    createdGroup.set({ did: ski.did, displayName: 'Ski trip' }, 'groups');
    mock({ 'GET /api/groups': { json: { groups: [{ ...ski, connected: false }] } } });
    render(<App />);
    expect(await step(FIND)).toBeTruthy();
  });

  it('stays closed for a group it created once seen', async () => {
    createdGroup.set({ did: ski.did, displayName: 'Ski trip' }, 'welcome');
    mock({ 'GET /api/welcome': { json: { seen: true } } });
    render(<App />);
    await homeAlone();
  });

  it('keeps a group it created but didn’t finish when closed', async () => {
    createdGroup.set({ did: ski.did, displayName: 'Ski trip' }, 'welcome');
    mock();
    render(<App />);
    await step('Start a new group');
    press('Close');
    await homeAlone();
    expect(createdGroup.list().map((g) => g.did)).toEqual([ski.did]);
  });
});

describe('what Home reads from the address', () => {
  it('reads no return from a group’s host', async () => {
    at(`/?${new URLSearchParams({ welcome: 'add', connected: trip.did, group: trip.did })}`);
    mock({ 'GET /api/invites': { json: { invites: [invite] } } });
    render(<App />);
    await homeAlone();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['group', 'groupSignIn', 'notMember', 'groupNotReady'])('tells no group’s outcome: %s', async (code) => {
    at(`/?error=${code}&group=${encodeURIComponent(trip.did)}`);
    mock();
    render(<App />);
    expect(await step(FIND)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(new URL(document.URL).searchParams.has('error')).toBe(false);
  });

  it('tells a failed sign-in to Afterm on Home, with no dialog', async () => {
    at('/?error=login');
    const calls = mock();
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toBe('Signing in did not work. Try again.');
    await homeAlone();
    expect(new URL(document.URL).search).toBe('');
    expect(marked(calls)).toBe(0);
  });

  it.each([
    [4900, true],
    [5100, false]
  ])('waits 5 seconds for the welcome screen: answered after %i ms', async (ms, opens) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    try {
      const calls = mock();
      const answer = hold('/api/connections');
      render(<App />);
      await vi.waitFor(async () => {
        await advance(0);
        expect(screen.getByRole('heading', { name: 'Nothing to split yet' })).toBeTruthy();
      });
      await advance(ms);
      answer();
      await advance(10);
      expect(screen.queryByRole('dialog') !== null).toBe(opens);
      expect(marked(calls)).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
