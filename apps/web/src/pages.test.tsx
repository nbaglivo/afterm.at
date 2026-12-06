import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { mockApi } from './test-util.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const group = 'did:plc:group0000000000000000000';
const assign = vi.fn();

beforeEach(() => {
  vi.stubGlobal('location', { ...window.location, assign, pathname: '/' });
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  assign.mockReset();
});

const view = (isAdmin: boolean) => ({
  group: { did: group, handle: 'trip.groups.test', displayName: 'Trip' },
  me: { did: alice, roles: isAdmin ? ['admin', 'member'] : ['member'], isAdmin },
  members: [
    { did: alice, roles: ['admin', 'member'] },
    { did: bob, roles: ['member'] }
  ],
  people: { [alice]: 'alice.test', [bob]: 'bob.test' },
  items: [],
  balances: {},
  transfers: []
});

describe('login', () => {
  it('asks for a handle and goes to the PDS', async () => {
    const calls = mockApi({
      'GET /api/me': { status: 401, json: { error: 'AuthRequired' } },
      'POST /api/login': { json: { url: 'https://pds.test/authorize' } }
    });
    render(<App />);
    fireEvent.change(await screen.findByLabelText(/handle/i), { target: { value: 'alice.test' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/authorize'));
    expect(calls.find((c) => c.key === 'POST /api/login')!.body).toEqual({ handle: 'alice.test' });
  });
});

describe('home', () => {
  it('lists groups and pending invites, and accepts an invite', async () => {
    const calls = mockApi({
      'GET /api/me': { json: { did: alice, handle: 'alice.test' } },
      'GET /api/groups': { json: { groups: [{ did: group, displayName: 'Trip' }] } },
      'GET /api/invites': {
        json: { invites: [{ group: { did: 'did:plc:other', handle: 'hikers.groups.test' }, message: 'Come!', createdAt: '' }] }
      },
      'POST /api/invites/did%3Aplc%3Aother/accept': { json: { url: 'https://host.test/connect' } },
      'GET /api/host': { json: { handleDomain: '.groups.test' } },
      'POST /api/groups': { json: { group: 'did:plc:new', url: 'https://host.test/create' } }
    });
    render(<App />);
    expect(await screen.findByText('Trip')).toBeTruthy();
    expect(await screen.findByText(/Come!/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /accept/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://host.test/connect'));
    expect(await screen.findByText('.groups.test')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/group name/i), { target: { value: 'Ski trip 2027!' } });
    expect((screen.getByLabelText(/^handle/i) as HTMLInputElement).value).toBe('ski-trip-2027');
    fireEvent.click(screen.getByRole('button', { name: /create a group/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://host.test/create'));
    expect(calls.find((c) => c.key === 'POST /api/groups')!.body).toEqual({ name: 'Ski trip 2027!', handle: 'ski-trip-2027' });
  });
});

describe('group page', () => {
  const at = () => {
    window.history.replaceState(null, '', `/groups/${encodeURIComponent(group)}`);
    vi.stubGlobal('location', { ...window.location, assign, pathname: `/groups/${encodeURIComponent(group)}` });
  };

  it('shows the invite form to admins only', async () => {
    at();
    mockApi({
      'GET /api/me': { json: { did: alice } },
      [`GET /api/groups/${encodeURIComponent(group)}`]: { json: view(false) }
    });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Trip' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^invite$/i })).toBeNull();
  });

  it('lets an admin invite by handle', async () => {
    at();
    const calls = mockApi({
      'GET /api/me': { json: { did: alice } },
      [`GET /api/groups/${encodeURIComponent(group)}`]: { json: view(true) },
      [`POST /api/groups/${encodeURIComponent(group)}/invites`]: { json: { uri: 'x' } }
    });
    render(<App />);
    fireEvent.change(await screen.findByLabelText(/invite by handle/i), { target: { value: 'carol.test' } });
    fireEvent.click(screen.getByRole('button', { name: /^invite$/i }));
    expect(await screen.findByText(/invited @carol.test/i)).toBeTruthy();
    expect(calls.at(-1)!.body).toEqual({ handle: 'carol.test' });
  });

  it('offers to connect when the user has no group session yet', async () => {
    at();
    mockApi({
      'GET /api/me': { json: { did: alice } },
      [`GET /api/groups/${encodeURIComponent(group)}`]: { status: 403, json: { error: 'NotConnected' } },
      [`POST /api/groups/${encodeURIComponent(group)}/connect`]: { json: { url: 'https://host.test/c' } }
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /connect/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://host.test/c'));
  });
});
