import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { memoryStorage, mockApi } from './test-util.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const assign = vi.fn();
const me = { 'GET /api/me': { json: { did: alice, handle: 'alice.test' } } };
const signedOut = { 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } };
const REQ = 'GET /api/oauth/requests/abc';

beforeEach(() => {
  memoryStorage();
  memoryStorage('sessionStorage');
  vi.stubGlobal('navigator', { ...navigator, languages: ['en'], language: 'en' });
  window.history.replaceState(null, '', '/authorize?request=abc');
  vi.stubGlobal('location', { ...window.location, assign, pathname: '/authorize', search: '?request=abc' });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  assign.mockReset();
});

const cimd = { client: { name: 'Claude', kind: 'cimd', domain: 'claude.ai', redirectHost: 'claude.ai' }, scope: 'mcp' };
const dcr = { client: { name: 'Sketchy', kind: 'dcr', domain: null, redirectHost: 'example.test' }, scope: 'mcp' };

describe('approval page', () => {
  it('shows the client name, what it can do, and the verified domain for CIMD', async () => {
    mockApi({ ...me, [REQ]: { json: cimd } });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Connect Claude to Afterm.at' })).toBeTruthy();
    expect(screen.getByText('See your groups and balances')).toBeTruthy();
    expect(screen.getByText('Add expenses as you')).toBeTruthy();
    expect(screen.getByText('Claude · verified as claude.ai')).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('shows where a verified client sends you back, without a warning when it is the same site', async () => {
    mockApi({ ...me, [REQ]: { json: cimd } });
    render(<App />);
    const host = await screen.findByText('claude.ai', { selector: 'strong' });
    expect(host.parentElement!.textContent).toBe('It will send you back to claude.ai. That is where the access goes.');
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('warns when a verified client sends you back to a different site', async () => {
    const elsewhere = {
      client: { name: 'Claude', kind: 'cimd', domain: 'raw.githubusercontent.com', redirectHost: 'attacker.example' },
      scope: 'mcp'
    };
    mockApi({ ...me, [REQ]: { json: elsewhere } });
    render(<App />);
    const note = await screen.findByRole('note');
    expect(note.textContent).toContain(
      'Different site: it was verified as raw.githubusercontent.com, but it will send you back to another site.'
    );
    expect(within(note).getByText('attacker.example').tagName).toBe('STRONG');
  });

  it('says the name is unverified for DCR', async () => {
    mockApi({ ...me, [REQ]: { json: dcr } });
    render(<App />);
    const note = await screen.findByRole('note');
    expect(note.textContent).toContain('Unverified: this name was chosen by the app, not checked by Afterm.at');
    expect(note.textContent).toContain('Sketchy');
    expect(within(note).getByText('example.test').tagName).toBe('STRONG');
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1.textContent).toBe('Connect an assistant to Afterm.at');
    expect(h1.textContent).not.toContain('Sketchy');
  });

  it('Allow approves and goes to the redirect', async () => {
    const calls = mockApi({
      ...me,
      [REQ]: { json: cimd },
      'POST /api/oauth/requests/abc/approve': { json: { redirect: 'https://claude.ai/cb?code=1' } }
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://claude.ai/cb?code=1'));
    expect(calls.some((c) => c.key === 'POST /api/oauth/requests/abc/approve')).toBe(true);
  });

  it('Deny denies and goes to the redirect', async () => {
    const calls = mockApi({
      ...me,
      [REQ]: { json: cimd },
      'POST /api/oauth/requests/abc/deny': { json: { redirect: 'https://claude.ai/cb?error=access_denied' } }
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Deny' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://claude.ai/cb?error=access_denied'));
    expect(calls.some((c) => c.key === 'POST /api/oauth/requests/abc/deny')).toBe(true);
  });

  it('shows the expired message on a 404', async () => {
    mockApi({ ...me, [REQ]: { status: 404, json: { error: 'NotFound' } } });
    render(<App />);
    expect(
      await screen.findByText('This request has expired. Start connecting again from your assistant.')
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
  });

  it('signed out, shows the login and returns here after signing in', async () => {
    const calls = mockApi({ ...signedOut, 'POST /api/login': { json: { url: 'https://pds.test/authorize' } } });
    render(<App />);
    fireEvent.change(await screen.findByLabelText(/handle/i), { target: { value: 'alice.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/login')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /api/login')!.body).toEqual({
      handle: 'alice.test',
      returnTo: '/authorize?request=abc'
    });
  });
});
