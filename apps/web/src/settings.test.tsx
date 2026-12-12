import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
