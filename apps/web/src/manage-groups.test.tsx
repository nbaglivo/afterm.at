import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { monthStart } from './look.ts';
import { createdGroup } from './created-group.ts';
import { fakeTabs, memoryStorage, mockApi } from './test-util.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const flat = { did: 'did:plc:flat0000000000000000000', displayName: 'Flat', connected: true };
const trip = { did: 'did:plc:trip0000000000000000000', displayName: 'Trip', connected: false };
const connectKey = (did: string) => `POST /api/groups/${encodeURIComponent(did)}/connect`;
const assign = vi.fn();
const WAITING = 'Waiting for you to approve it in the other tab';
let tabs: ReturnType<typeof fakeTabs>;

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
  tabs = fakeTabs();
  // jsdom has no scrolling.
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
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
    await waitFor(() => expect(container.querySelector('main .add-live[aria-live="polite"]')).toBeNull());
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
    expect(await within(other).findByText(WAITING)).toBeTruthy();
    expect(within(other).getByText(WAITING).closest('[aria-live="polite"]')).toBeTruthy();
    expect(tabs.tabs.sent).toEqual(['https://pds.test/authorize']);
    expect(calls.find((c) => c.key === connectKey(trip.did))!.body).toEqual({});
    expect(assign).not.toHaveBeenCalled();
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
    const listed = await row('Trip');
    fireEvent.click(within(listed).getByRole('button'));
    const told = await within(listed).findByText('The group host did not answer. Try again.');
    expect(told.closest('[aria-live="polite"]')).toBeTruthy();
    expect(within(listed).getByRole('button', { name: 'Try again Trip' })).toBeTruthy();
  });

  /** Trip and Flat, with /api/groups listing Trip as connected once `connected.trip` is set. */
  const serveConnect = (extra: Parameters<typeof mockApi>[0] = {}) => {
    const connected = { trip: false };
    const calls = mock([], { 'GET /api/groups': () => ({ json: { groups: [flat, { ...trip, connected: connected.trip }] } }), ...extra });
    return { calls, connected };
  };
  const tell = (outcome: { group: string; problem?: string }) => act(async () => tabs.tell(outcome));

  it('marks a group just connected, with its Settings link, and loads the groups again', async () => {
    const { calls, connected } = serveConnect({
      'GET /api/group-search': { json: { search: 'on' } },
      'GET /api/found-groups': { json: { search: 'on', groups: [], incomplete: false } }
    });
    const { container } = render(<App />);
    const listed = await row('Trip');
    await screen.findByText('No other groups found');
    const searches = calls.filter((c) => c.key === 'GET /api/found-groups').length;
    expect(searches).toBe(1);
    fireEvent.click(within(listed).getByRole('button', { name: 'Connect Trip' }));
    await within(listed).findByText(WAITING);
    // The approvals ask /api/groups themselves: only the page asks for the summary.
    const loads = calls.filter((c) => c.key.startsWith('GET /api/summary')).length;
    const tile = screen.getByRole('button', { name: 'Start a new group' });
    tile.focus();
    connected.trip = true;
    await tell({ group: trip.did });
    await within(listed).findByText('Connected');
    expect(listed.isConnected).toBe(true);
    expect(listed.classList.contains('new')).toBe(true);
    expect(within(listed).getByText('Connected').closest('[aria-live="polite"]')).toBeTruthy();
    const settings = within(listed).getByRole('link', { name: 'Settings Trip' });
    expect(settings.getAttribute('href')).toBe(`/groups/${encodeURIComponent(trip.did)}/settings`);
    expect(within(await row('Flat')).queryByText('Connected')).toBeNull();
    await waitFor(() => expect(calls.filter((c) => c.key.startsWith('GET /api/summary')).length).toBeGreaterThan(loads));
    expect(container.querySelector('main [aria-busy]')).toBeNull();
    expect(document.activeElement).toBe(tile);
    expect(calls.filter((c) => c.key === 'GET /api/found-groups')).toHaveLength(searches);
  });

  it('folds the start tile once its new group connects, and takes the focus to the group', async () => {
    const hikers = { did: 'did:plc:hikers0000000000000000000', displayName: 'Hikers' };
    const made = { connected: false };
    mock([], {
      'GET /api/groups': () => ({ json: { groups: made.connected ? [flat, { ...hikers, connected: true }] : [flat] } }),
      'POST /api/groups': { json: { group: hikers.did, url: 'https://pds.test/create' } }
    });
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView');
    render(<App />);
    await row('Flat');
    fireEvent.click(tile('Start a new group'));
    fireEvent.change(screen.getByLabelText('Group name'), { target: { value: 'Hikers' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await screen.findByText('Hikers was created');
    made.connected = true;
    await tell({ group: hikers.did });
    const listed = await row('Hikers');
    await waitFor(() => expect(tile('Start a new group').getAttribute('aria-expanded')).toBe('false'));
    expect(listed.classList.contains('new')).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(listed));
    expect(scrolled).toHaveBeenCalled();
    fireEvent.click(tile('Start a new group'));
    const name = screen.getByLabelText('Group name') as HTMLInputElement;
    expect(name.value).toBe('');
    expect(document.activeElement).toBe(listed);
  });

  it('keeps what is typed, and the focus, when a group connects', async () => {
    const { calls, connected } = serveConnect();
    render(<App />);
    const listed = await row('Trip');
    fireEvent.click(within(listed).getByRole('button', { name: 'Connect Trip' }));
    await within(listed).findByText(WAITING);
    fireEvent.click(tile('Connect a group'));
    const field = screen.getByLabelText('Its handle or a link to it') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'fi' } });
    field.focus();
    // The approvals ask /api/groups themselves: only the page asks for the summary.
    const loads = calls.filter((c) => c.key.startsWith('GET /api/summary')).length;
    connected.trip = true;
    await tell({ group: trip.did });
    await within(listed).findByText('Connected');
    await waitFor(() => expect(calls.filter((c) => c.key.startsWith('GET /api/summary')).length).toBeGreaterThan(loads));
    expect(screen.getByLabelText('Its handle or a link to it')).toBe(field);
    expect(field.value).toBe('fi');
    expect(document.activeElement).toBe(field);
  });

  it('goes to the Settings link when Open again is gone', async () => {
    const { connected } = serveConnect();
    render(<App />);
    const listed = await row('Trip');
    const connect = within(listed).getByRole('button', { name: 'Connect Trip' });
    connect.focus();
    fireEvent.click(connect);
    await waitFor(() => expect(document.activeElement).toBe(within(listed).getByRole('button', { name: 'Open again Trip' })));
    connected.trip = true;
    await tell({ group: trip.did });
    await waitFor(() => expect(document.activeElement).toBe(within(listed).getByRole('link', { name: 'Settings Trip' })));
  });

  it('marks no group that is not connected', async () => {
    serveConnect();
    render(<App />);
    const listed = await row('Trip');
    fireEvent.click(within(listed).getByRole('button', { name: 'Connect Trip' }));
    await within(listed).findByText(WAITING);
    await tell({ group: trip.did });
    expect(within(listed).queryByText('Connected')).toBeNull();
    expect(listed.classList.contains('new')).toBe(false);
    expect(within(listed).getByText(WAITING)).toBeTruthy();
  });

  it('marks no group it isn’t waiting for', async () => {
    const { connected } = serveConnect();
    render(<App />);
    const listed = await row('Trip');
    connected.trip = true;
    await tell({ group: trip.did });
    expect(within(listed).queryByText('Connected')).toBeNull();
    expect(within(listed).getByRole('button', { name: 'Connect Trip' })).toBeTruthy();
  });

  it.each([
    ['NotAMember', 'You’re not in Trip.', null],
    ['GroupSignIn', 'You didn’t finish signing in to the group’s host, so it isn’t connected.', {}],
    ['GroupNotReady', 'Trip was created, but it isn’t ready yet.', { setup: true }]
  ])('tells what went wrong in its row: %s', async (problem, text, retry) => {
    const { calls } = serveConnect();
    render(<App />);
    const listed = await row('Trip');
    fireEvent.click(within(listed).getByRole('button', { name: 'Connect Trip' }));
    await within(listed).findByText(WAITING);
    await tell({ group: trip.did, problem });
    expect(await within(listed).findByText(text)).toBeTruthy();
    if (!retry) return expect(within(listed).queryByRole('button', { name: 'Try again Trip' })).toBeNull();
    fireEvent.click(within(listed).getByRole('button', { name: 'Try again Trip' }));
    await within(listed).findByText(WAITING);
    expect(calls.filter((c) => c.key === connectKey(trip.did)).map((c) => c.body)).toEqual([{}, retry]);
  });

  it('offers to finish a group created here after a reload, without creating it twice', async () => {
    const calls = mock([], { 'POST /api/groups': { json: { group: trip.did, url: 'https://pds.test/create' } } });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start a new group' }));
    fireEvent.change(screen.getByLabelText('Group name'), { target: { value: 'Trip' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    expect(await screen.findByText('Trip was created')).toBeTruthy();
    expect(tabs.tabs.sent).toEqual(['https://pds.test/create']);
    cleanup();

    const again = mock([trip]);
    render(<App />);
    await row('Trip');
    expect(tile('Start a new group').getAttribute('aria-expanded')).toBe('true');
    const form = screen.getByText('Trip was created').closest('.add-body')!;
    expect(within(form as HTMLElement).getByText('Trip was created, but it isn’t ready yet.')).toBeTruthy();
    fireEvent.click(within(form as HTMLElement).getByRole('button', { name: 'Try again' }));
    await within(form as HTMLElement).findByText(WAITING);
    expect([...calls, ...again].filter((c) => c.key.startsWith('POST'))).toEqual([
      { key: 'POST /api/groups', body: { name: 'Trip', handle: 'trip' } },
      { key: connectKey(trip.did), body: { setup: true } }
    ]);
  });

  it('marks a group started here in the list once connected', async () => {
    const connected = { trip: false };
    mock([], {
      'GET /api/groups': () => ({ json: { groups: connected.trip ? [flat, { ...trip, connected: true }] : [flat] } }),
      'POST /api/groups': { json: { group: trip.did, url: 'https://pds.test/create' } }
    });
    render(<App />);
    await row('Flat');
    fireEvent.click(tile('Start a new group'));
    fireEvent.change(screen.getByLabelText('Group name'), { target: { value: 'Trip' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await screen.findByText('Trip was created');
    connected.trip = true;
    await act(async () => tabs.tell({ group: trip.did }));
    const listed = await row('Trip');
    await waitFor(() => expect(listed.classList.contains('new')).toBe(true));
    expect(within(listed).getByText('Connected').closest('[aria-live="polite"]')).toBeTruthy();
    expect(within(listed).getByRole('link', { name: 'Settings Trip' })).toBeTruthy();
    expect((screen.getByLabelText('Group name') as HTMLInputElement).value).toBe('');
  });

  it('sets up a new group that was not ready when it is connected from the list', async () => {
    createdGroup.set({ did: trip.did, displayName: 'Trip' }, 'groups');
    const calls = mock([trip]);
    render(<App />);
    const listed = await row('Trip');
    expect(await within(listed).findByText('Trip was created, but it isn’t ready yet.')).toBeTruthy();
    fireEvent.click(within(listed).getByRole('button', { name: 'Try again Trip' }));
    await within(listed).findByText(WAITING);
    expect(calls.find((c) => c.key === connectKey(trip.did))!.body).toEqual({ setup: true });
  });
});
