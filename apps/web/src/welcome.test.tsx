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
    expect(await step('Find your groups')).toBeTruthy();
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
    await step('Find your groups');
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
    const first = await step('Find your groups');
    expect(document.activeElement).toBe(first);
    press('Skip');
    expect(document.activeElement).toBe(await step('Add a group'));
    press('Use an assistant');
    expect(document.activeElement).toBe(await step('Add expenses by just saying so'));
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
    expect(await step('Find your groups')).toBeTruthy();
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
    ['connected', `connected=${encodeURIComponent(trip.did)}`],
    ['error', `error=groupNotReady&group=${encodeURIComponent(trip.did)}`]
  ])('forgets the return on reload: %s', async (_, query) => {
    sessionStorage.setItem('afterm.connecting', trip.did);
    at(`/?welcome=add&${query}`);
    mock();
    render(<App />);
    await step('Add a group');
    expect(new URL(document.URL).search).toBe('');
    expect(sessionStorage.getItem('afterm.connecting')).toBeNull();
    cleanup();
    at(document.URL);
    render(<App />);
    expect(await step('Find your groups')).toBeTruthy();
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
