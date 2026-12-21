import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { memoryStorage, mockApi } from './test-util.ts';

const film = 'did:plc:film00000000000000000000';
const me = { 'GET /api/me': { json: { did: 'did:plc:alice', handle: 'alice.test' } } };

let events: unknown[] = [];
class FakeChannel {
  onmessage = null;
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  postMessage(data: unknown) {
    events.push([this.name, data]);
  }
  close() {}
}

const at = (path: string, search = '') => {
  window.history.replaceState(null, '', path + search);
  vi.stubGlobal('location', { ...window.location, pathname: path, search, href: document.URL });
};
const groups = (...list: object[]) => ({ ...me, 'GET /api/groups': { json: { groups: list } } });

beforeEach(() => {
  memoryStorage();
  memoryStorage('sessionStorage');
  events = [];
  vi.stubGlobal('navigator', { ...navigator, languages: ['en'], language: 'en' });
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  vi.stubGlobal('close', () => void events.push('close'));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const goTo = () => screen.getByRole('link', { name: 'Go to Afterm.at' }).getAttribute('href');
const noShell = () => expect(screen.queryByRole('navigation')).toBeNull();

describe('/connecting', () => {
  it.each(['groups.grain.social', 'localhost:3000', '127.0.0.1:8080'])('says where it goes: %s', async (host) => {
    at('/connecting', `?host=${encodeURIComponent(host)}`);
    const calls = mockApi(me);
    render(<App />);
    expect(await screen.findByText(`Taking you to ${host}…`)).toBeTruthy();
    expect(goTo()).toBe('/');
    noShell();
    await waitFor(() => expect(calls.map((c) => c.key)).toEqual(['GET /api/me']));
    expect(events).toEqual([]);
  });

  it.each(['', '?host=', '?host=your%20bank.com', '?host=a.test%2Fpath', '?host=me%40a.test', '?host=a.test%3A123456', '?host=Call%20us'])(
    'shows the general text without a host name: %s',
    async (search) => {
      at('/connecting', search);
      mockApi(me);
      render(<App />);
      expect(await screen.findByText('Taking you to the group’s host…')).toBeTruthy();
    }
  );

  it('doesn’t wait to know who is signed in', () => {
    at('/connecting');
    mockApi(me);
    render(<App />);
    expect(screen.getByText('Taking you to the group’s host…')).toBeTruthy();
  });
});

describe('/connected', () => {
  it('doesn’t wait to know who is signed in, and shows no sidebar', async () => {
    at('/connected', `?connected=${encodeURIComponent(film)}`);
    mockApi(groups({ did: film, connected: true }));
    const { container } = render(<App />);
    expect(container.querySelector('.sidebar')).toBeNull();
    expect(events).toEqual([['afterm.groups', { group: film }], 'close']);
    expect(await screen.findByText('Your group is connected')).toBeTruthy();
    expect(container.querySelector('.sidebar')).toBeNull();
  });

  it('announces and closes', async () => {
    at('/connected', `?connected=${encodeURIComponent(film)}`);
    const calls = mockApi(groups({ did: film, displayName: 'Film club', connected: true }));
    render(<App />);
    expect((await screen.findByText('Film club is connected')).closest('[role=status]')).not.toBeNull();
    expect(screen.getByText('You can close this tab.')).toBeTruthy();
    expect(events).toEqual([['afterm.groups', { group: film }], 'close']);
    expect(goTo()).toBe('/');
    noShell();
    expect(calls.map((c) => c.key).sort()).toEqual(['GET /api/groups', 'GET /api/me']);
  });

  it('names the group only from the person’s list', async () => {
    at('/connected', `?connected=${encodeURIComponent(film)}&name=Film`);
    mockApi(groups({ did: film, connected: true }));
    render(<App />);
    expect(await screen.findByText('Your group is connected')).toBeTruthy();
    expect(document.body.textContent).not.toContain('did:plc');
  });

  it.each([
    ['not in the list', groups({ did: 'did:plc:other', displayName: 'Other', connected: true })],
    ['no list', me],
    ['signed out', { 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } }, 'GET /api/groups': { status: 401, json: { error: 'AuthRequired' } } }]
  ])('claims neither success nor failure for a group it can’t find: %s', async (_name, routes) => {
    at('/connected', `?connected=${encodeURIComponent(film)}&name=Film`);
    mockApi(routes);
    render(<App />);
    const told = await screen.findByText('Check your group in Afterm.at');
    expect(told.closest('[role=status]')).not.toBeNull();
    expect(screen.getByText('Afterm.at shows whether it is connected.')).toBeTruthy();
    expect(screen.queryByText(/is connected$/)).toBeNull();
    expect(screen.queryByText('Your group is connected')).toBeNull();
    expect(screen.queryByText('The group isn’t connected')).toBeNull();
    expect(screen.queryByRole('button', { name: /sign in/i })).toBeNull();
    expect(document.body.textContent).not.toContain('did:plc');
  });

  it('doesn’t say connected of a group the list says isn’t', async () => {
    at('/connected', `?connected=${encodeURIComponent(film)}`);
    mockApi(groups({ did: film, displayName: 'Film club', connected: false }));
    render(<App />);
    expect(await screen.findByText('The group isn’t connected')).toBeTruthy();
    expect(screen.queryByText(/ is connected/)).toBeNull();
  });

  it.each([
    ['notMember', 'NotAMember', 'You are not a member of this group.', 'You can close this tab.'],
    ['groupSignIn', 'GroupSignIn', 'You didn’t finish signing in to the group’s host, so it isn’t connected.', 'Go back to Afterm.at to try again.'],
    ['groupNotReady', 'GroupNotReady', 'Your new group was created, but it isn’t ready yet.', 'Go back to Afterm.at to try again.'],
    ['group', 'GroupFailed', 'Setting up the group did not work. Try again.', 'Go back to Afterm.at to try again.']
  ])('tells each problem: %s', async (code, problem, text, next) => {
    at('/connected', `?error=${code}&group=${encodeURIComponent(film)}`);
    const calls = mockApi(me);
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toContain(text);
    expect(screen.getByText('The group isn’t connected')).toBeTruthy();
    expect(screen.getByText(next)).toBeTruthy();
    // It stays open, to be read.
    expect(events).toEqual([['afterm.groups', { group: film, problem }]]);
    expect(calls.map((c) => c.key)).toEqual(['GET /api/me']);
    noShell();
  });

  it('tells a failure that names no group', async () => {
    at('/connected', '?error=group');
    mockApi(me);
    render(<App />);
    expect(await screen.findByText('Setting up the group did not work. Try again.')).toBeTruthy();
    expect(events).toEqual([]);
  });

  it.each(['', `?error=Pay%20now&group=${film}`, '?error=toString', '?connected=Your%20bank', `?group=${film}`])(
    'shows the general text and announces nothing: %s',
    async (search) => {
      at('/connected', search);
      mockApi(me);
      render(<App />);
      const told = await screen.findByRole('alert');
      expect(told.textContent).toBe('The group isn’t connectedGo back to Afterm.at to try again.');
      expect(events).toEqual([]);
    }
  );

  it('leaves the address clean', async () => {
    at('/connected', `?error=groupSignIn&group=${encodeURIComponent(film)}`);
    mockApi(me);
    render(<App />);
    await waitFor(() => expect(new URL(document.URL).search).toBe(''));
    expect(new URL(document.URL).pathname).toBe('/connected');
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('tells the outcome when who is signed in can’t be had', async () => {
    at('/connected', `?error=groupSignIn&group=${encodeURIComponent(film)}`);
    mockApi({ 'GET /api/me': { status: 503, json: { error: 'Unavailable' } } });
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toContain('You didn’t finish signing in');
    expect(events).toEqual([['afterm.groups', { group: film, problem: 'GroupSignIn' }]]);
    noShell();
  });

  it('says it is connected when who is signed in can’t be had', async () => {
    at('/connected', `?connected=${encodeURIComponent(film)}`);
    mockApi({ ...groups({ did: film, displayName: 'Film club', connected: true }), 'GET /api/me': { status: 503, json: { error: 'Unavailable' } } });
    render(<App />);
    expect(await screen.findByText('Film club is connected')).toBeTruthy();
    expect(events).toEqual([['afterm.groups', { group: film }], 'close']);
  });

  describe('reloaded', () => {
    const reload = (search = '') => {
      cleanup();
      at('/connected', search);
      render(<App />);
    };

    it('shows and announces the same success again', async () => {
      at('/connected', `?connected=${encodeURIComponent(film)}`);
      mockApi(groups({ did: film, displayName: 'Film club', connected: true }));
      render(<App />);
      expect(await screen.findByText('Film club is connected')).toBeTruthy();
      await waitFor(() => expect(new URL(document.URL).search).toBe(''));
      reload();
      expect(await screen.findByText('Film club is connected')).toBeTruthy();
      expect(screen.queryByText('The group isn’t connected')).toBeNull();
      expect(events).toEqual([['afterm.groups', { group: film }], 'close', ['afterm.groups', { group: film }], 'close']);
    });

    it('shows and announces the same problem again', async () => {
      at('/connected', `?error=notMember&group=${encodeURIComponent(film)}`);
      mockApi(me);
      render(<App />);
      expect(await screen.findByText('You are not a member of this group.')).toBeTruthy();
      reload();
      expect(await screen.findByText('You are not a member of this group.')).toBeTruthy();
      expect(events).toEqual([
        ['afterm.groups', { group: film, problem: 'NotAMember' }],
        ['afterm.groups', { group: film, problem: 'NotAMember' }]
      ]);
    });

    it('takes a newer outcome over the one kept', async () => {
      at('/connected', `?error=notMember&group=${encodeURIComponent(film)}`);
      mockApi(groups({ did: film, displayName: 'Film club', connected: true }));
      render(<App />);
      expect(await screen.findByText('You are not a member of this group.')).toBeTruthy();
      reload(`?connected=${encodeURIComponent(film)}`);
      expect(await screen.findByText('Film club is connected')).toBeTruthy();
      reload();
      expect(await screen.findByText('Film club is connected')).toBeTruthy();
    });

    it('keeps nothing for another tab', async () => {
      at('/connected', `?connected=${encodeURIComponent(film)}`);
      mockApi(groups({ did: film, displayName: 'Film club', connected: true }));
      render(<App />);
      expect(await screen.findByText('Film club is connected')).toBeTruthy();
      memoryStorage('sessionStorage');
      events = [];
      reload();
      expect((await screen.findByRole('alert')).textContent).toBe('The group isn’t connectedGo back to Afterm.at to try again.');
      expect(events).toEqual([]);
    });
  });
});
