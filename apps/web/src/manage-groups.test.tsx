import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { monthStart } from './look.ts';
import { memoryStorage, mockApi } from './test-util.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const flat = { did: 'did:plc:flat0000000000000000000', displayName: 'Flat', connected: true };
const trip = { did: 'did:plc:trip0000000000000000000', displayName: 'Trip', connected: false };
const connectKey = (did: string) => `POST /api/groups/${encodeURIComponent(did)}/connect`;
const assign = vi.fn();

/** Opens the address, as after a full page load. */
const at = (address: string) => {
  window.history.replaceState(null, '', address);
  const { pathname, search, href } = new URL(document.URL);
  vi.stubGlobal('location', { ...window.location, assign, pathname, search, href });
};
const mock = (groups: object[], extra: Parameters<typeof mockApi>[0] = {}) =>
  mockApi({
    'GET /api/me': { json: { did: alice, handle: 'alice.test' } },
    'GET /api/groups': { json: { groups } },
    [`GET /api/summary?since=${encodeURIComponent(monthStart())}`]: {
      json: { groups: [{ ...flat, members: 3, balance: {}, spent: {} }] }
    },
    'GET /api/group-search': { json: { search: 'ask' } },
    'GET /api/host': { json: { handleDomain: '.groups.example.com' } },
    [`GET /api/group-lookup?q=${encodeURIComponent(trip.did)}`]: {
      json: { ...trip, handle: 'trip.groups.example.com', host: 'pds.test', isGroup: true }
    },
    [connectKey(trip.did)]: { json: { url: 'https://pds.test/authorize' } },
    ...extra
  });
const row = async (name: string) => (await screen.findByText(name, { selector: '.manage-row strong' })).closest('li')!;
const tile = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  memoryStorage();
  memoryStorage('sessionStorage');
  at('/groups');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  assign.mockReset();
});

describe('manage groups', () => {
  it('shows the search, the tiles and your groups, in that order', async () => {
    mock([flat]);
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Manage groups' })).toBeTruthy();
    const inOrder = [
      await screen.findByRole('heading', { name: 'Find your groups on other hosts' }),
      tile('Start a new group'),
      tile('Connect a group'),
      screen.getByRole('heading', { name: 'Your groups' }),
      await row('Flat')
    ];
    for (const [i, element] of inOrder.slice(1).entries()) {
      expect(inOrder[i]!.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('offers the search after it was turned off', async () => {
    const calls = mock([flat], { 'GET /api/group-search': { json: { search: 'off' } } });
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Find my groups' })).toBeTruthy();
    expect(calls.some((c) => c.key === 'GET /api/found-groups')).toBe(false);
  });

  it('has no search without a directory', async () => {
    mock([flat], { 'GET /api/group-search': { json: { search: 'unavailable' } } });
    const { container } = render(<App />);
    expect(await row('Flat')).toBeTruthy();
    await waitFor(() => expect(container.querySelector('main [aria-live="polite"]')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Find my groups' })).toBeNull();
    expect(tile('Start a new group').getAttribute('aria-expanded')).toBe('false');
    expect(tile('Connect a group').getAttribute('aria-expanded')).toBe('false');
  });

  it('lists groups with their people and settings', async () => {
    const calls = mock([flat, trip]);
    render(<App />);
    const connected = await row('Flat');
    expect(await within(connected).findByText('3 people')).toBeTruthy();
    const settings = within(connected).getByRole('link', { name: 'Settings Flat' });
    expect(settings.getAttribute('href')).toBe(`/groups/${encodeURIComponent(flat.did)}/settings`);
    expect(within(connected).queryByRole('button')).toBeNull();

    const other = await row('Trip');
    expect(other.textContent).not.toContain('people');
    expect(within(other).queryByRole('link')).toBeNull();
    fireEvent.click(within(other).getByRole('button', { name: 'Connect Trip' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/authorize'));
    expect(calls.find((c) => c.key === connectKey(trip.did))!.body).toEqual({ from: 'groups' });
    expect(sessionStorage.getItem('afterm.connecting')).toBe(trip.did);
  });

  it('lists groups without their people when the summary fails', async () => {
    mock([flat], { [`GET /api/summary?since=${encodeURIComponent(monthStart())}`]: { status: 500, json: { error: 'Boom' } } });
    const { container } = render(<App />);
    expect(within(await row('Flat')).getByRole('link', { name: 'Settings Flat' })).toBeTruthy();
    expect(container.textContent).not.toContain('people');
    expect(container.querySelector('main .error')).toBeNull();
  });

  it('says when there are no groups', async () => {
    mock([]);
    render(<App />);
    expect(await screen.findByText('No groups yet. Start one, or connect one you’re in.')).toBeTruthy();
  });

  it('tells when the groups could not be loaded, or one could not be connected', async () => {
    const failure = { status: 502, json: { error: 'UpstreamFailure' } };
    mock([], { 'GET /api/groups': failure });
    const { container } = render(<App />);
    expect((await screen.findByRole('alert')).textContent).toBe('The group host did not answer. Try again.');
    expect(container.querySelector('main [aria-busy]')).toBeNull();
    expect(screen.queryByText(/No groups yet/)).toBeNull();
    cleanup();

    mock([trip], { [connectKey(trip.did)]: failure });
    render(<App />);
    const connect = within(await row('Trip')).getByRole('button') as HTMLButtonElement;
    fireEvent.click(connect);
    expect((await screen.findByRole('alert')).textContent).toBe('The group host did not answer. Try again.');
    expect(connect.disabled).toBe(false);
  });

  it('marks a group just connected', async () => {
    sessionStorage.setItem('afterm.connecting', trip.did);
    at(`/groups?connected=${encodeURIComponent(trip.did)}`);
    mock([flat, { ...trip, connected: true }]);
    render(<App />);
    expect(within(await row('Trip')).getByText('Connected')).toBeTruthy();
    expect(within(await row('Flat')).queryByText('Connected')).toBeNull();
    expect(new URL(document.URL).pathname).toBe('/groups');
    expect(new URL(document.URL).search).toBe('');
  });

  it('marks no group that is not connected', async () => {
    sessionStorage.setItem('afterm.connecting', trip.did);
    at(`/groups?connected=${encodeURIComponent(trip.did)}`);
    mock([trip]);
    render(<App />);
    const listed = await row('Trip');
    expect(within(listed).queryByText('Connected')).toBeNull();
    expect(listed.classList.contains('new')).toBe(false);
    expect(within(listed).getByRole('button', { name: 'Connect Trip' })).toBeTruthy();
  });

  it('marks no group this tab did not send to sign in', async () => {
    at(`/groups?connected=${encodeURIComponent(trip.did)}`);
    mock([{ ...trip, connected: true }]);
    render(<App />);
    expect(within(await row('Trip')).queryByText('Connected')).toBeNull();
    expect(new URL(document.URL).search).toBe('');
  });

  it.each([
    ['notMember', 'You’re not in Trip.', null],
    ['groupSignIn', 'You didn’t finish signing in to pds.test, so Trip isn’t connected.', { from: 'groups' }],
    ['groupNotReady', 'Trip was created, but it isn’t ready yet.', { from: 'groups', setup: true }]
  ])('opens the connect tile with what went wrong: %s', async (code, text, retry) => {
    sessionStorage.setItem('afterm.connecting', trip.did);
    at(`/groups?error=${code}&group=${encodeURIComponent(trip.did)}`);
    const calls = mock([]);
    render(<App />);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(tile('Connect a group').getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(new URL(document.URL).search).toBe('');
    expect(sessionStorage.getItem('afterm.connecting')).toBeNull();
    if (!retry) return expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/authorize'));
    expect(calls.filter((c) => c.key.startsWith('POST'))).toEqual([{ key: connectKey(trip.did), body: retry }]);
  });

  it('offers to finish a group created here after a reload, without creating it twice', async () => {
    const calls = mock([], { 'POST /api/groups': { json: { group: trip.did, url: 'https://pds.test/create' } } });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start a new group' }));
    fireEvent.change(screen.getByLabelText('Group name'), { target: { value: 'Trip' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/create'));
    cleanup();

    const again = mock([trip]);
    render(<App />);
    expect(await screen.findByText('Trip was created, but it isn’t ready yet.')).toBeTruthy();
    expect(tile('Start a new group').getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/authorize'));
    expect([...calls, ...again].filter((c) => c.key.startsWith('POST'))).toEqual([
      { key: 'POST /api/groups', body: { name: 'Trip', handle: 'trip', from: 'groups' } },
      { key: connectKey(trip.did), body: { from: 'groups', setup: true } }
    ]);
  });

  it.each([`connected=${trip.did}`, `error=groupNotReady&group=${trip.did}`])(
    'leaves the start tile closed once a sign-in named the group created: %s',
    async (query) => {
      sessionStorage.setItem('afterm.connecting', trip.did);
      sessionStorage.setItem('afterm.createdGroup', JSON.stringify({ did: trip.did, name: 'Trip', from: 'groups' }));
      at(`/groups?${query}`);
      mock([trip]);
      render(<App />);
      await row('Trip');
      expect(tile('Start a new group').getAttribute('aria-expanded')).toBe('false');
      expect(sessionStorage.getItem('afterm.createdGroup')).toBeNull();
    }
  );

  it('sets up a new group that was not ready when it is connected from the list', async () => {
    sessionStorage.setItem('afterm.connecting', trip.did);
    at(`/groups?error=groupNotReady&group=${encodeURIComponent(trip.did)}`);
    const calls = mock([trip]);
    render(<App />);
    fireEvent.click(within(await row('Trip')).getByRole('button', { name: 'Connect Trip' }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(calls.find((c) => c.key === connectKey(trip.did))!.body).toEqual({ from: 'groups', setup: true });
  });

  it.each([
    ['notMember', 'You are not a member of this group.', null],
    ['groupSignIn', 'You didn’t finish signing in to the group’s host, so it isn’t connected.', null],
    ['groupNotReady', 'Your new group was created, but it isn’t ready yet.', null],
    ['groupSignIn', 'You didn’t finish signing in to the group’s host, so it isn’t connected.', trip.did]
  ])('names no group this tab did not try to connect: %s', async (code, banner, tried) => {
    if (tried) sessionStorage.setItem('afterm.connecting', tried);
    at(`/groups?error=${code}&group=${encodeURIComponent('did:web:evil.example')}`);
    const calls = mock([flat]);
    render(<App />);
    await row('Flat');
    expect(screen.getByRole('alert').textContent).toBe(banner);
    expect(document.body.textContent).not.toContain('evil.example');
    expect(tile('Connect a group').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(calls.some((c) => c.key.includes('group-lookup'))).toBe(false);
    expect(sessionStorage.getItem('afterm.connecting')).toBeNull();
  });

  it.each([
    ['the mark', `connected=${encodeURIComponent(trip.did)}`, 'Connected'],
    ['the error', `error=notMember&group=${encodeURIComponent(trip.did)}`, 'You’re not in Trip.']
  ])('forgets the result on reload: %s', async (_, query, text) => {
    sessionStorage.setItem('afterm.connecting', trip.did);
    at(`/groups?${query}`);
    mock([{ ...trip, connected: true }]);
    render(<App />);
    expect(await screen.findByText(text)).toBeTruthy();
    cleanup();
    at(document.URL);
    render(<App />);
    await row('Trip');
    expect(screen.queryByText(text)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(tile('Connect a group').getAttribute('aria-expanded')).toBe('false');
  });
});
