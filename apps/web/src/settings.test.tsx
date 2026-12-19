import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { monthStart } from './look.ts';
import { memoryStorage, mockApi } from './test-util.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

beforeEach(() => {
  memoryStorage();
  memoryStorage('sessionStorage');
  vi.stubGlobal('location', { ...window.location, assign: vi.fn(), pathname: '/settings', origin: 'https://afterm.at' });
  window.history.replaceState(null, '', '/settings');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const base = {
  'GET /api/me': { json: { did: alice, handle: 'alice.test' } },
  'GET /api/groups': { json: { groups: [] } },
  [`GET /api/summary?since=${encodeURIComponent(monthStart())}`]: { json: { groups: [] } },
  'GET /api/invites': { json: { invites: [] } },
  'GET /api/history/past': { json: { remaining: 0 } }
};

const connections = [
  { id: 'c1', name: 'Claude', domain: 'claude.ai', createdAt: '2026-12-01T10:00:00.000Z', lastUsedAt: '2026-12-10T10:00:00.000Z' },
  { id: 'c2', name: 'ChatGPT', domain: null, createdAt: '2026-12-02T10:00:00.000Z', lastUsedAt: null }
];

describe('connected assistants in Settings', () => {
  it('lists each assistant with its domain and dates', async () => {
    mockApi({ ...base, 'GET /api/connections': { json: { connections } } });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Connected assistants' })).toBeTruthy();
    expect(await screen.findByText('Claude · claude.ai')).toBeTruthy();
    expect(screen.getByText('ChatGPT')).toBeTruthy();
    expect(screen.getByText(/Connected .*2026.* · last used .*2026/)).toBeTruthy();
    expect(screen.getByText(/Connected .*2026.* · last used never/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Disconnect' })).toHaveLength(2);
  });

  it('disconnects at once and removes the row', async () => {
    const calls = mockApi({
      ...base,
      'GET /api/connections': { json: { connections } },
      'DELETE /api/connections/c1': { json: { ok: true } }
    });
    render(<App />);
    await screen.findByText('Claude · claude.ai');
    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[0]!);
    await waitFor(() => expect(screen.queryByText('Claude · claude.ai')).toBeNull());
    expect(calls.some((c) => c.key === 'DELETE /api/connections/c1')).toBe(true);
    expect(screen.getByText('ChatGPT')).toBeTruthy();
  });

  it('points to the setup steps when none is connected', async () => {
    mockApi({ ...base, 'GET /api/connections': { json: { connections: [] } } });
    render(<App />);
    expect(await screen.findByText('No assistants connected yet.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'How to connect' }).getAttribute('href')).toBe('/assistants');
  });

  it('keeps the setup link with assistants connected', async () => {
    mockApi({ ...base, 'GET /api/connections': { json: { connections } } });
    render(<App />);
    await screen.findByText('Claude · claude.ai');
    expect(screen.getByRole('link', { name: 'How to connect' }).getAttribute('href')).toBe('/assistants');
  });

  it('keeps the row and shows the error when disconnecting fails', async () => {
    mockApi({
      ...base,
      'GET /api/connections': { json: { connections } },
      'DELETE /api/connections/c1': { status: 500, json: { error: 'Boom', message: 'It broke' } }
    });
    render(<App />);
    await screen.findByText('Claude · claude.ai');
    const row = screen.getByText('Claude · claude.ai').closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText('It broke')).toBeTruthy();
    expect(screen.getByText('Claude · claude.ai')).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Disconnect' }).hasAttribute('disabled')).toBe(false);
  });
});

describe('account in Settings', () => {
  it('names the account and the handle it signed in with', async () => {
    mockApi({
      ...base,
      'GET /api/me': { json: { did: alice, handle: 'alice.test', displayName: 'Alice' } },
      'GET /api/connections': { json: { connections: [] } }
    });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Alice' })).toBeTruthy();
    expect(screen.getByText(/^Signed in as/).textContent).toMatch(/^Signed in as @alice\.test\. Your groups/);
  });

  it('falls back to the handle when there is no name', async () => {
    mockApi({ ...base, 'GET /api/connections': { json: { connections: [] } } });
    render(<App />);
    expect(await screen.findByRole('heading', { name: '@alice.test' })).toBeTruthy();
    expect(screen.getByText(/^Signed in as/).textContent).toContain('@alice.test');
  });
});

describe('finding groups on other hosts in Settings', () => {
  const name = 'Find my groups on other hosts';
  const withConnections = { ...base, 'GET /api/connections': { json: { connections: [] } } };

  it('turns the search on and off', async () => {
    let state = 'off';
    const calls = mockApi({
      ...withConnections,
      'GET /api/group-search': () => ({ json: { search: state } }),
      'PUT /api/group-search': (init) => {
        state = JSON.parse(String(init?.body)).on ? 'on' : 'off';
        return { json: { search: state } };
      }
    });
    render(<App />);
    const toggle = await screen.findByRole('switch', { name });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    expect(calls.find((c) => c.key === 'PUT /api/group-search')!.body).toEqual({ on: true });
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(calls.filter((c) => c.key === 'PUT /api/group-search').map((c) => c.body)).toEqual([{ on: true }, { on: false }]);
    expect(calls.some((c) => c.key.includes('found-groups'))).toBe(false);
  });

  it('shows the value the server answered and is disabled while saving', async () => {
    let answer: (r: Response) => void = () => {};
    mockApi({ ...withConnections, 'GET /api/group-search': { json: { search: 'off' } } });
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const inner = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((input: string, init?: RequestInit) =>
      init?.method === 'PUT' ? new Promise<Response>((r) => (answer = r)) : inner(input, init)
    );
    render(<App />);
    const toggle = await screen.findByRole('switch', { name });
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(true));
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    answer(new Response(JSON.stringify({ search: 'on' })));
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    expect(toggle.hasAttribute('disabled')).toBe(false);
  });

  it('treats not answered as off', async () => {
    mockApi({ ...withConnections, 'GET /api/group-search': { json: { search: 'ask' } } });
    render(<App />);
    expect((await screen.findByRole('switch', { name })).getAttribute('aria-checked')).toBe('false');
  });

  it('goes back when saving fails, and clears the error on the next try', async () => {
    let fail = true;
    mockApi({
      ...withConnections,
      'GET /api/group-search': { json: { search: 'off' } },
      'PUT /api/group-search': () => (fail ? { status: 500, json: { error: 'Boom', message: 'It broke' } } : { json: { search: 'on' } })
    });
    render(<App />);
    const toggle = await screen.findByRole('switch', { name });
    fireEvent.click(toggle);
    expect(await screen.findByText('It broke')).toBeTruthy();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(toggle.hasAttribute('disabled')).toBe(false);
    fail = false;
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    expect(screen.queryByText('It broke')).toBeNull();
  });

  /** The request was made and its answer has been handled. */
  const answered = async (calls: { key: string }[]) => {
    await waitFor(() => expect(calls.some((c) => c.key === 'GET /api/group-search')).toBe(true));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  };

  it('has no switch without a directory', async () => {
    const calls = mockApi({ ...withConnections, 'GET /api/group-search': { json: { search: 'unavailable' } } });
    render(<App />);
    await screen.findByRole('heading', { name: 'Connected assistants' });
    await answered(calls);
    expect(screen.queryByRole('switch', { name })).toBeNull();
    expect(screen.queryByText('Find my groups on other hosts')).toBeNull();
  });

  it('has no switch when the answer fails to load', async () => {
    const calls = mockApi({ ...withConnections, 'GET /api/group-search': { status: 500, json: { error: 'Boom' } } });
    render(<App />);
    await screen.findByRole('heading', { name: 'Connected assistants' });
    await answered(calls);
    expect(screen.queryByRole('switch', { name })).toBeNull();
    expect(screen.queryByText('Find my groups on other hosts')).toBeNull();
  });

  it('shows nothing for the row while the choice loads', async () => {
    mockApi({ ...withConnections, 'GET /api/group-search': { json: { search: 'off' } } });
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const inner = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((input: string, init?: RequestInit) =>
      input === '/api/group-search' ? new Promise<Response>(() => {}) : inner(input, init)
    );
    render(<App />);
    await screen.findByRole('heading', { name: 'Connected assistants' });
    expect(screen.queryByText('Find my groups on other hosts')).toBeNull();
  });
});
