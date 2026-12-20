import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { monthStart } from './look.ts';
import { memoryStorage, mockApi } from './test-util.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const group = 'did:plc:group0000000000000000000';
const assign = vi.fn();

beforeEach(() => {
  memoryStorage();
  memoryStorage('sessionStorage');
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
  confirmations: {},
  balances: {},
  transfers: []
});

const at = (path: string) => {
  window.history.replaceState(null, '', path);
  vi.stubGlobal('location', { ...window.location, assign, pathname: path });
};

const browserLanguages = (languages: string[]) =>
  vi.stubGlobal('navigator', { ...navigator, languages, language: languages[0] });

describe('language when signed out', () => {
  it('follows the browser, and the switcher changes it for this visit only', async () => {
    browserLanguages(['es-AR', 'en']);
    mockApi({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Una forma simple de compartir gastos con tu grupo' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('es-AR');
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByRole('heading', { name: 'A simple way to share expenses with your group' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'English' }).getAttribute('aria-pressed')).toBe('true');
    cleanup();
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Una forma simple de compartir gastos con tu grupo' })).toBeTruthy();
  });

  it('falls back to English for a browser in neither language', async () => {
    browserLanguages(['fr-FR']);
    mockApi({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'A simple way to share expenses with your group' })).toBeTruthy();
  });

  it('shows a failed sign-in from the redirect in the language, then drops it from the address', async () => {
    browserLanguages(['es']);
    window.history.replaceState(null, '', '/?error=login');
    vi.stubGlobal('location', { ...location, assign, pathname: '/', search: '?error=login', href: document.URL });
    mockApi({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toBe('No se pudo ingresar. Probá de nuevo.');
    expect(new URL(document.URL).search).toBe('');
  });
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

  it('shows it is working while the sign-in starts', async () => {
    mockApi({
      'GET /api/me': { status: 401, json: { error: 'AuthRequired' } },
      'POST /api/login': { json: { url: 'https://pds.test/authorize' } }
    });
    render(<App />);
    fireEvent.change(await screen.findByLabelText(/handle/i), { target: { value: 'alice.test' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    const button = screen.getByRole('button', { name: /sign in/i });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.querySelector('.btn-loader .spinner')).not.toBeNull();
  });

  it('shows which provider it is reaching while an account is started', async () => {
    at('/signup');
    mockApi({
      'GET /api/me': { status: 401, json: { error: 'AuthRequired' } },
      'POST /api/signup': { json: { url: 'https://eurosky.test/authorize' } }
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /eurosky/i }));
    expect(screen.getByRole('button', { name: /eurosky/i }).getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button', { name: /bluesky/i }).getAttribute('aria-busy')).toBeNull();
  });

  it('links to sign-up, which links back to sign in', async () => {
    mockApi({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
    render(<App />);
    const link = await screen.findByRole('link', { name: /create an account/i });
    expect(link.getAttribute('href')).toBe('/signup');
    expect(screen.queryByRole('button', { name: /eurosky/i })).toBeNull();
    cleanup();
    at('/signup');
    render(<App />);
    expect((await screen.findByRole('link', { name: /sign in/i })).getAttribute('href')).toBe('/');
    expect(screen.queryByLabelText(/your handle/i)).toBeNull();
  });

  it('creates an account at the chosen provider', async () => {
    at('/signup');
    const calls = mockApi({
      'GET /api/me': { status: 401, json: { error: 'AuthRequired' } },
      'POST /api/signup': { json: { url: 'https://eurosky.test/authorize' } }
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /eurosky/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://eurosky.test/authorize'));
    expect(calls.find((c) => c.key === 'POST /api/signup')!.body).toEqual({ provider: 'https://eurosky.social' });
  });

  it('creates an account at a provider typed in, and says when it takes no sign-ups', async () => {
    at('/signup');
    const calls = mockApi({
      'GET /api/me': { status: 401, json: { error: 'AuthRequired' } },
      'POST /api/signup': {
        status: 400,
        json: { error: 'SignupUnsupported', message: "That provider can't create accounts from here." }
      }
    });
    render(<App />);
    expect(screen.queryByLabelText(/provider address/i)).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /other provider/i }));
    fireEvent.change(screen.getByLabelText(/provider address/i), { target: { value: 'pds.example' } });
    fireEvent.click(screen.getByRole('button', { name: /^create account$/i }));
    expect(await screen.findByText(/can't create accounts from here/i)).toBeTruthy();
    expect(calls.find((c) => c.key === 'POST /api/signup')!.body).toEqual({ provider: 'pds.example' });
    expect(assign).not.toHaveBeenCalled();
  });

  it('floats expense bubbles until the animations switch turns them off', async () => {
    mockApi({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
    const { container } = render(<App />);
    const toggle = await screen.findByRole('switch', { name: /animations/i });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await waitFor(() => expect(container.querySelector('.hero .bubble svg.ic')).toBeTruthy());
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(container.querySelector('.hero .bubble')).toBeNull();
    expect(localStorage.getItem('afterm.animations')).toBe('off');
  });
});

describe('handle suggestions', () => {
  const typeahead = (q: string) =>
    `GET https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead?q=${q}&limit=6`;
  const signedOut = { 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } };
  const login = { 'POST /api/login': { json: { url: 'https://pds.test/authorize' } } };
  const twoAlices = {
    json: {
      actors: [
        { did: alice, handle: 'alice.bsky.social', displayName: 'Alice', avatar: 'https://cdn.test/a.jpg' },
        { did: bob, handle: 'alice.eurosky.social' }
      ]
    }
  };
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const type = async (value: string) => {
    const field = await screen.findByRole('combobox', { name: /handle/i });
    (field as HTMLInputElement).focus();
    fireEvent.change(field, { target: { value } });
    return field as HTMLInputElement;
  };

  it('suggests handles as you type', async () => {
    mockApi({ ...signedOut, [typeahead('alic')]: twoAlices });
    render(<App />);
    const field = await type('alic');
    const options = within(await screen.findByRole('listbox')).getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]!.textContent).toContain('Alice');
    expect(options[0]!.textContent).toContain('@alice.bsky.social');
    expect(options[0]!.querySelector('img')!.getAttribute('src')).toBe('https://cdn.test/a.jpg');
    expect(options[1]!.querySelector('img')).toBeNull();
    expect(field.getAttribute('aria-expanded')).toBe('true');
  });

  it('fills the field with the picked handle without signing in', async () => {
    const calls = mockApi({ ...signedOut, ...login, [typeahead('alic')]: twoAlices });
    render(<App />);
    const field = await type('alic');
    const options = within(await screen.findByRole('listbox')).getAllByRole('option');
    fireEvent.mouseDown(options[1]!);
    expect(field.value).toBe('alice.eurosky.social');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(calls.some((c) => c.key === 'POST /api/login')).toBe(false);
  });

  it('picks with the keyboard, then signs in with it', async () => {
    const calls = mockApi({ ...signedOut, ...login, [typeahead('alic')]: twoAlices });
    render(<App />);
    const field = await type('alic');
    await screen.findByRole('listbox');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(field.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[1]!.id);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(field.value).toBe('alice.eurosky.social');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(calls.some((c) => c.key === 'POST /api/login')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/authorize'));
    expect(calls.find((c) => c.key === 'POST /api/login')!.body).toEqual({ handle: 'alice.eurosky.social' });
  });

  it('wraps around with the arrow keys', async () => {
    mockApi({ ...signedOut, [typeahead('alic')]: twoAlices });
    render(<App />);
    const field = await type('alic');
    await screen.findByRole('listbox');
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(field.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[1]!.id);
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(field.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0]!.id);
  });

  it('searches without the @ and leaves what was typed', async () => {
    mockApi({ ...signedOut, [typeahead('alic')]: twoAlices });
    render(<App />);
    const field = await type('@alic');
    await screen.findByRole('listbox');
    expect(field.value).toBe('@alic');
  });

  it('does not search below two characters', async () => {
    const calls = mockApi(signedOut);
    render(<App />);
    await type('a');
    await wait(400);
    expect(calls.some((c) => c.key.includes('searchActorsTypeahead'))).toBe(false);
  });

  it('shows only the answer for what was typed last', async () => {
    let releaseAl = () => {};
    const calls = mockApi({ ...signedOut, [typeahead('alic')]: twoAlices });
    const real = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string, init?: RequestInit) =>
        input.includes('q=al&')
          ? new Promise<Response>((resolve) => {
              releaseAl = () =>
                resolve(new Response(JSON.stringify({ actors: [{ did: bob, handle: 'albert.bsky.social' }] })));
            })
          : real(input, init)
      )
    );
    render(<App />);
    await type('al');
    await wait(300);
    await type('alic');
    await screen.findByRole('listbox');
    releaseAl();
    await wait(50);
    expect(screen.queryByText('@albert.bsky.social')).toBeNull();
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(calls.some((c) => c.key === typeahead('alic'))).toBe(true);
  });

  it('signs in as before when suggestions fail', async () => {
    const calls = mockApi({ ...signedOut, ...login, [typeahead('alic')]: { status: 500, json: { error: 'Down' } } });
    render(<App />);
    await type('alic');
    await wait(400);
    expect(calls.some((c) => c.key === typeahead('alic'))).toBe(true);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(calls.find((c) => c.key === 'POST /api/login')!.body).toEqual({ handle: 'alic' });
  });

  it('closes the suggestions with Escape', async () => {
    mockApi({ ...signedOut, [typeahead('alic')]: twoAlices });
    render(<App />);
    const field = await type('alic');
    await screen.findByRole('listbox');
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(field.getAttribute('aria-expanded')).toBe('false');
  });

  it('stops searching when the field loses focus', async () => {
    const calls = mockApi({ ...signedOut, [typeahead('alic')]: twoAlices });
    render(<App />);
    const field = await type('alic');
    fireEvent.blur(field);
    await wait(400);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(calls.some((c) => c.key === typeahead('alic'))).toBe(false);
  });

  it('does not open suggestions over a field that is not focused', async () => {
    mockApi({ ...signedOut, [typeahead('alic')]: twoAlices });
    render(<App />);
    const field = await screen.findByRole('combobox', { name: /handle/i });
    fireEvent.change(field, { target: { value: 'alic' } });
    expect(document.activeElement).not.toBe(field);
    await wait(400);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('forgets the highlight when typing on, so Enter keeps what was typed', async () => {
    mockApi({ ...signedOut, [typeahead('alic')]: twoAlices, [typeahead('alice')]: { json: { actors: [] } } });
    render(<App />);
    const field = await type('alic');
    await screen.findByRole('listbox');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.change(field, { target: { value: 'alice' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(field.value).toBe('alice');
  });

  it('closes the suggestions when the field is cleared', async () => {
    mockApi({ ...signedOut, [typeahead('alic')]: twoAlices });
    render(<App />);
    await type('alic');
    await screen.findByRole('listbox');
    await type('');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('keeps the field friendly to password managers and phone keyboards', async () => {
    mockApi(signedOut);
    render(<App />);
    const field = await screen.findByRole('combobox', { name: /handle/i });
    expect(field.getAttribute('autocomplete')).toBe('username');
    expect(field.getAttribute('autocapitalize')).toBe('none');
    expect(field.getAttribute('spellcheck')).toBe('false');
  });
});

describe('overview', () => {
  it('adds up my balances across groups, shows each group, and accepts an invite', async () => {
    mockApi({
      'GET /api/me': { json: { did: alice, handle: 'alice.test' } },
      'GET /api/groups': { json: { groups: [{ did: group, displayName: 'Trip' }, { did: 'did:plc:flat', displayName: 'Flat' }] } },
      [`GET /api/summary?since=${encodeURIComponent(monthStart())}`]: {
        json: {
          groups: [
            { did: group, displayName: 'Trip', members: 3, balance: { EUR: 9620 }, spent: { EUR: 24210 } },
            { did: 'did:plc:flat', displayName: 'Flat', members: 2, balance: { EUR: -3800, USD: 500 }, spent: { EUR: 1000 } }
          ]
        }
      },
      'GET /api/invites': {
        json: { invites: [{ group: { did: 'did:plc:other', handle: 'hikers.groups.test' }, message: 'Come!', createdAt: '' }] }
      },
      'POST /api/invites/did%3Aplc%3Aother/accept': { json: { url: 'https://host.test/connect' } }
    });
    render(<App />);
    expect(await screen.findByRole('heading', { name: "You're owed EUR\u00a058,20" })).toBeTruthy();
    expect(screen.getByText('EUR 96,20')).toBeTruthy();
    expect(screen.getByText('EUR 38,00')).toBeTruthy();
    expect(screen.getByText('EUR 252,10')).toBeTruthy();
    expect(screen.getByText('+ USD 5.00')).toBeTruthy();
    expect(screen.getByText("you're owed EUR 96,20")).toBeTruthy();
    expect(screen.getByText('you owe EUR 38,00')).toBeTruthy();
    expect(screen.getByRole('link', { name: /settle up/i }).getAttribute('href')).toBe(`/groups/${encodeURIComponent(group)}/settle`);
    expect(await screen.findByText(/Come!/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /accept/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://host.test/connect'));
  });

  it('shows placeholders, not an empty overview, while the summary loads', async () => {
    mockApi({
      'GET /api/me': { json: { did: alice, handle: 'alice.test' } },
      'GET /api/groups': { json: { groups: [{ did: group, displayName: 'Trip' }] } },
      'GET /api/invites': { json: { invites: [] } }
    });
    const answer = globalThis.fetch as (input: string, init?: RequestInit) => Promise<Response>;
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
      input.startsWith('/api/summary') ? new Promise<Response>(() => {}) : answer(input, init)
    );
    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('.group-card')).toBeTruthy());
    expect(screen.queryByText('Nothing to split yet')).toBeNull();
    expect(screen.queryByText('EUR 0,00')).toBeNull();
    expect(container.querySelector('.hero[aria-busy="true"]')).toBeTruthy();
  });

  it('floats made-up expenses through the hero, unless animations are off', async () => {
    const summary = { groups: [{ did: group, displayName: 'Trip', members: 2, balance: {}, spent: {} }] };
    mockApi({
      'GET /api/me': { json: { did: alice, handle: 'alice.test' } },
      'GET /api/groups': { json: { groups: [{ did: group, displayName: 'Trip' }] } },
      [`GET /api/summary?since=${encodeURIComponent(monthStart())}`]: { json: summary },
      'GET /api/invites': { json: { invites: [] } }
    });
    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('.hero .bubble')).toBeTruthy());
    const first = container.querySelector('.hero .bubble')!;
    expect(first.textContent).toBe('Ana pizza night · EUR\u00a042,00');
    expect(first.querySelector('svg.ic')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: /animations/i }));
    expect(container.querySelector('.hero .bubble')).toBeNull();
  });

  it('creates a group from its own page, the handle following the name', async () => {
    at('/groups/new');
    const calls = mockApi({
      'GET /api/me': { json: { did: alice } },
      'GET /api/groups': { json: { groups: [] } },
      'GET /api/host': { json: { handleDomain: '.groups.test' } },
      'POST /api/groups': { json: { group: 'did:plc:new', url: 'https://host.test/create' } }
    });
    render(<App />);
    expect(await screen.findByText('.groups.test')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/group name/i), { target: { value: 'Ski trip 2027!' } });
    expect((screen.getByLabelText(/^handle/i) as HTMLInputElement).value).toBe('ski-trip-2027');
    fireEvent.click(screen.getByRole('button', { name: /create a group/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://host.test/create'));
    expect(calls.find((c) => c.key === 'POST /api/groups')!.body).toEqual({ name: 'Ski trip 2027!', handle: 'ski-trip-2027' });
  });
});

describe('sidebar', () => {
  const signedIn = { 'GET /api/me': { json: { did: alice } }, 'GET /api/groups': { json: { groups: [] } } };
  const narrow = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches }));

  it('collapses on wide screens and remembers it', async () => {
    narrow(false);
    at('/groups/new');
    mockApi(signedIn);
    const { container } = render(<App />);
    const toggle = await screen.findByRole('button', { name: /collapse sidebar/i });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('.sidebar.collapsed')).toBeTruthy();
    expect(localStorage.getItem('afterm.sidebar')).toBe('collapsed');
    cleanup();
    render(<App />);
    expect(await screen.findByRole('button', { name: /expand sidebar/i })).toBeTruthy();
  });

  it('melts the name into the mark when collapsed on wide screens', async () => {
    narrow(false);
    localStorage.setItem('afterm.animations', 'off');
    at('/groups/new');
    mockApi(signedIn);
    const { container } = render(<App />);
    const toggle = await screen.findByRole('button', { name: /collapse sidebar/i });
    const melt = () => container.querySelector('.sidebar .wm')!.getAttribute('data-melt');
    expect(melt()).toBe('text');
    fireEvent.click(toggle);
    expect(melt()).toBe('mark');
    fireEvent.click(toggle);
    expect(melt()).toBe('text');
  });

  it('keeps the name in the bar on narrow screens', async () => {
    narrow(true);
    localStorage.setItem('afterm.animations', 'off');
    at('/groups/new');
    mockApi(signedIn);
    const { container } = render(<App />);
    await screen.findByRole('button', { name: /expand sidebar/i });
    expect(container.querySelector('.sidebar .wm')!.getAttribute('data-melt')).toBe('text');
  });

  it("shows the signed-in user's name, else their handle", async () => {
    at('/groups/new');
    mockApi({ ...signedIn, 'GET /api/me': { json: { did: alice, handle: 'alice.test', displayName: 'Alice' } } });
    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('.me-name')?.textContent).toBe('Alice'));
    expect(container.querySelector('.me-name')!.getAttribute('title')).toBe('@alice.test');
    cleanup();
    mockApi({ ...signedIn, 'GET /api/me': { json: { did: alice, handle: 'alice.test' } } });
    const again = render(<App />);
    await waitFor(() => expect(again.container.querySelector('.me-name')?.textContent).toBe('@alice.test'));
  });

  it('starts collapsed on narrow screens and folds back after navigating', async () => {
    narrow(true);
    at('/groups/new');
    mockApi(signedIn);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /expand sidebar/i }));
    expect(screen.getByRole('button', { name: /collapse sidebar/i })).toBeTruthy();
    at('/');
    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    expect(await screen.findByRole('button', { name: /expand sidebar/i })).toBeTruthy();
    expect(localStorage.getItem('afterm.sidebar')).toBeNull();
  });
});

describe('group page', () => {
  const here = () => at(`/groups/${encodeURIComponent(group)}`);
  const base = { 'GET /api/me': { json: { did: alice } }, 'GET /api/groups': { json: { groups: [] } } };

  it('shows the invite form to admins only', async () => {
    here();
    mockApi({ ...base, [`GET /api/groups/${encodeURIComponent(group)}`]: { json: view(false) } });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Trip' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /invite/i })).toBeNull();
  });

  it('lets an admin invite by handle', async () => {
    here();
    const calls = mockApi({
      ...base,
      [`GET /api/groups/${encodeURIComponent(group)}`]: { json: view(true) },
      [`POST /api/groups/${encodeURIComponent(group)}/invites`]: { json: { uri: 'x' } }
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /invite people/i }));
    fireEvent.change(screen.getByLabelText(/invite by handle/i), { target: { value: 'carol.test' } });
    fireEvent.click(screen.getByRole('button', { name: /^invite$/i }));
    expect(await screen.findByText(/invited @carol.test/i)).toBeTruthy();
    expect(calls.at(-1)!.body).toEqual({ handle: 'carol.test' });
  });

  it('offers to connect when the user has no group session yet', async () => {
    here();
    mockApi({
      ...base,
      [`GET /api/groups/${encodeURIComponent(group)}`]: { status: 403, json: { error: 'NotConnected' } },
      [`POST /api/groups/${encodeURIComponent(group)}/connect`]: { json: { url: 'https://host.test/c' } }
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^connect$/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://host.test/c'));
  });
});

/** Opens the language dropdown in Settings and picks a language from it. */
async function pickLanguage(current: RegExp, next: RegExp) {
  fireEvent.click(await screen.findByRole('button', { name: current }));
  fireEvent.click(screen.getByRole('option', { name: next }));
}

describe('language when signed in', () => {
  const home = (language: string | null) => ({
    'GET /api/me': { json: { did: alice, handle: 'alice.test', language } },
    'GET /api/groups': { json: { groups: [{ did: group, displayName: 'Trip' }] } },
    [`GET /api/summary?since=${encodeURIComponent(monthStart())}`]: {
      json: { groups: [{ did: group, displayName: 'Trip', members: 3, balance: { USD: 9620 }, spent: { ARS: 5050 } }] }
    },
    'GET /api/invites': { json: { invites: [] } }
  });

  it('uses the saved language over the browser, and money keeps its own format', async () => {
    browserLanguages(['en-US']);
    mockApi(home('es'));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Te deben USD\u00a096.20' })).toBeTruthy();
    expect(screen.getByText('+ ARS 50,50')).toBeTruthy();
    expect(screen.getByText('3 personas')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ajustes' }).getAttribute('href')).toBe('/settings');
  });

  it('follows the browser until a language is saved', async () => {
    browserLanguages(['es-AR']);
    mockApi(home(null));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Te deben USD\u00a096.20' })).toBeTruthy();
  });

  it('switches at once in Settings and saves the choice', async () => {
    browserLanguages(['en-US']);
    at('/settings');
    const calls = mockApi({ ...home(null), 'PUT /api/preferences': { json: { language: 'es' } } });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeTruthy();
    await pickLanguage(/^Language English$/, /Español/);
    expect(screen.getByRole('heading', { name: 'Ajustes' })).toBeTruthy();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Idioma Español' })).toBe(document.activeElement);
    expect(await screen.findByText('Listo. Tu idioma te sigue a otros dispositivos.')).toBeTruthy();
    expect(calls.find((c) => c.key === 'PUT /api/preferences')!.body).toEqual({ language: 'es' });
  });

  it('picks from the keyboard, says more languages are coming, and closes on Escape', async () => {
    browserLanguages(['en-US']);
    at('/settings');
    const calls = mockApi({ ...home(null), 'PUT /api/preferences': { json: { language: 'es' } } });
    render(<App />);
    const trigger = await screen.findByRole('button', { name: 'Language English' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const list = screen.getByRole('listbox', { name: 'Language' });
    expect(list).toBe(document.activeElement);
    expect(screen.getByText('More languages are coming')).toBeTruthy();
    fireEvent.keyDown(list, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger).toBe(document.activeElement);
    expect(calls.some((c) => c.key === 'PUT /api/preferences')).toBe(false);

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Enter' });
    expect(screen.getByRole('heading', { name: 'Ajustes' })).toBeTruthy();
    expect(await screen.findByText('Listo. Tu idioma te sigue a otros dispositivos.')).toBeTruthy();
  });

  it('opens Settings from the gear at the foot of the sidebar', async () => {
    browserLanguages(['en-US']);
    mockApi(home(null));
    render(<App />);
    const gear = await screen.findByRole('link', { name: 'Settings' });
    expect(gear.closest('.side-foot')).toBeTruthy();
    expect(gear.getAttribute('href')).toBe('/settings');
    expect(gear.getAttribute('aria-current')).toBeNull();
    cleanup();
    at('/settings');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('aria-current')).toBe('page');
  });

  it('asks to sign in again when the session may not save it, and saves it after signing back in', async () => {
    browserLanguages(['en-US']);
    at('/settings');
    mockApi({
      ...home(null),
      'PUT /api/preferences': { status: 403, json: { error: 'ScopeMissingError', message: 'Missing scope' } },
      'POST /api/logout': { json: { ok: true } }
    });
    render(<App />);
    await pickLanguage(/^Language English$/, /Español/);
    expect(
      await screen.findByText('Volvé a ingresar para guardar tu idioma. Hasta entonces vale solo para esta visita.')
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Ajustes' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Volver a ingresar' }));
    expect(await screen.findByRole('heading', { name: 'Una forma simple de compartir gastos con tu grupo' })).toBeTruthy();

    // Back from the OAuth round trip: a new page load, a session that may save it.
    cleanup();
    at('/');
    const calls = mockApi({ ...home(null), 'PUT /api/preferences': { json: { language: 'es' } } });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Te deben USD\u00a096.20' })).toBeTruthy();
    await waitFor(() => expect(calls.find((c) => c.key === 'PUT /api/preferences')?.body).toEqual({ language: 'es' }));
    expect(sessionStorage.getItem('afterm.pendingLanguage')).toBeNull();
  });

  it('keeps the language for this visit and says why when saving fails for another reason', async () => {
    browserLanguages(['en-US']);
    at('/settings');
    mockApi({ ...home(null), 'PUT /api/preferences': { status: 502, json: { error: 'UpstreamFailure' } } });
    render(<App />);
    await pickLanguage(/^Language English$/, /Español/);
    expect(await screen.findByText('El servidor del grupo no respondió. Probá de nuevo.', { exact: false })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Volver a ingresar' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Ajustes' })).toBeTruthy();
  });
});

describe('history in the overview and Settings', () => {
  const base = (pending: number) => ({
    'GET /api/me': { json: { did: alice, handle: 'alice.test' } },
    'GET /api/groups': { json: { groups: [{ did: group, displayName: 'Trip' }] } },
    [`GET /api/summary?since=${encodeURIComponent(monthStart())}`]: {
      json: { groups: [{ did: group, displayName: 'Trip', members: 2, balance: {}, spent: {}, pending }] }
    },
    'GET /api/invites': { json: { invites: [] } }
  });

  it('Home shows the pending count of a group when above 0', async () => {
    mockApi(base(3));
    render(<App />);
    expect(await screen.findByText('3 to confirm')).toBeTruthy();
    cleanup();
    mockApi(base(0));
    render(<App />);
    await screen.findByText('all settled up');
    expect(screen.queryByText(/to confirm/)).toBeNull();
  });

  it('Settings runs batches until nothing remains, showing progress', async () => {
    at('/settings');
    const answers = [
      { written: 50, processed: 50, remaining: 20 },
      { written: 20, processed: 20, remaining: 0 }
    ];
    const calls = mockApi({
      ...base(0),
      'GET /api/history/past': { json: { remaining: 70 } },
      'POST /api/history/past': () => ({ json: answers.shift() })
    });
    render(<App />);
    const button = await screen.findByRole('button', { name: 'Add past expenses' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText('Done. Added 70 expenses.')).toBeTruthy();
    expect(calls.filter((c) => c.key === 'POST /api/history/past')).toHaveLength(2);
  });

  it('Settings keeps going after a batch that only dropped rows, and says nothing was left out', async () => {
    at('/settings');
    const answers = [
      { written: 0, processed: 10, remaining: 3 },
      { written: 3, processed: 3, remaining: 0 }
    ];
    const calls = mockApi({
      ...base(0),
      'GET /api/history/past': { json: { remaining: 13 } },
      'POST /api/history/past': () => ({ json: answers.shift() })
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add past expenses' }));
    expect(await screen.findByText('Done. Added 3 expenses.')).toBeTruthy();
    expect(screen.queryByText(/couldn't be added/)).toBeNull();
    expect(calls.filter((c) => c.key === 'POST /api/history/past')).toHaveLength(2);
  });

  it('Settings stops when a batch processes nothing and says what was left out', async () => {
    at('/settings');
    const answers = [
      { written: 2, processed: 2, failed: 0, remaining: 4 },
      { written: 0, processed: 0, failed: 0, remaining: 4 }
    ];
    const calls = mockApi({
      ...base(0),
      'GET /api/history/past': { json: { remaining: 6 } },
      'POST /api/history/past': () => ({ json: answers.shift() })
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add past expenses' }));
    expect(await screen.findByText(/4 expenses from groups you're not connected to couldn't be added/)).toBeTruthy();
    expect(screen.queryByText(/couldn't be written/)).toBeNull();
    expect(calls.filter((c) => c.key === 'POST /api/history/past')).toHaveLength(2);
  });

  it('Settings says how many could not be written when the PDS refused some, not the groups line', async () => {
    at('/settings');
    const answers = [
      { written: 3, processed: 3, failed: 2, remaining: 2 },
      { written: 0, processed: 0, failed: 0, remaining: 2 }
    ];
    mockApi({
      ...base(0),
      'GET /api/history/past': { json: { remaining: 5 } },
      'POST /api/history/past': () => ({ json: answers.shift() })
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add past expenses' }));
    expect(await screen.findByText(/2 expenses couldn't be written to your history\. Try again later\./)).toBeTruthy();
    expect(screen.queryByText(/not connected to/)).toBeNull();
  });

  it('Settings says the failed line in Spanish too', async () => {
    browserLanguages(['es-AR']);
    at('/settings');
    mockApi({
      ...base(0),
      'GET /api/history/past': { json: { remaining: 1 } },
      'POST /api/history/past': { json: { written: 0, processed: 0, failed: 1, remaining: 1 } }
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sumar gastos anteriores' }));
    expect(await screen.findByText(/No se pudo escribir 1 gasto en tu historial\. Probá más tarde\./)).toBeTruthy();
    expect(screen.queryByText(/no estás conectado/)).toBeNull();
  });

  it('Settings stops running batches once left', async () => {
    at('/settings');
    let resolve!: (r: Response) => void;
    let posts = 0;
    mockApi({ ...base(0), 'GET /api/history/past': { json: { remaining: 9 } } });
    const real = fetch as unknown as (i: string, init?: RequestInit) => Promise<Response>;
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
      if (init?.method === 'POST' && input === '/api/history/past') {
        posts++;
        return new Promise<Response>((r) => (resolve = r));
      }
      return real(input, init);
    });
    const view = render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add past expenses' }));
    await waitFor(() => expect(posts).toBe(1));
    view.unmount();
    resolve(new Response(JSON.stringify({ written: 5, processed: 5, remaining: 4 }), { status: 200 }));
    await new Promise((r) => setTimeout(r, 20));
    expect(posts).toBe(1);
  });

  it('Settings shows an error and the permission notice on ConsentRequired', async () => {
    at('/settings');
    mockApi({
      ...base(0),
      'GET /api/history/past': { json: { remaining: 2 } },
      'POST /api/history/past': { status: 403, json: { error: 'ConsentRequired' } },
      'POST /api/login': { json: { url: 'https://pds.test/auth' } }
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add past expenses' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Give permission' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/auth'));
  });
});

describe('home assistants card', () => {
  const title = 'Add expenses by talking to ChatGPT or Claude';
  const home = (connections: { status?: number; json: unknown }) =>
    mockApi({
      'GET /api/me': { json: { did: alice, handle: 'alice.test' } },
      'GET /api/groups': { json: { groups: [] } },
      [`GET /api/summary?since=${encodeURIComponent(monthStart())}`]: { json: { groups: [] } },
      'GET /api/invites': { json: { invites: [] } },
      'GET /api/connections': connections
    });
  const asked = (calls: { key: string }[]) => calls.some((c) => c.key === 'GET /api/connections');

  it('shows when no assistant is connected', async () => {
    home({ json: { connections: [] } });
    render(<App />);
    expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
    expect(screen.getByRole('link', { name: /How to connect/ }).getAttribute('href')).toBe('/assistants');
  });

  it('stays hidden once an assistant is connected', async () => {
    const calls = home({
      json: { connections: [{ id: 'c1', name: 'Claude', domain: 'claude.ai', createdAt: '2026-12-01T00:00:00Z', lastUsedAt: null }] }
    });
    render(<App />);
    await screen.findByRole('heading', { name: 'Your groups' });
    await waitFor(() => expect(asked(calls)).toBe(true));
    await act(async () => {});
    expect(screen.queryByRole('heading', { name: title })).toBeNull();
  });

  it('stays hidden, without an error, when connections fail', async () => {
    const calls = home({ status: 500, json: { error: 'Boom' } });
    const { container } = render(<App />);
    await waitFor(() => expect(asked(calls)).toBe(true));
    await act(async () => {});
    expect(screen.queryByRole('heading', { name: title })).toBeNull();
    expect(container.querySelector('.error')).toBeNull();
  });

  it('goes away for good once dismissed', async () => {
    home({ json: { connections: [] } });
    const first = render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('heading', { name: title })).toBeNull();
    expect(localStorage.getItem('afterm.assistantsCard')).toBe('dismissed');
    first.unmount();
    const calls = home({ json: { connections: [] } });
    render(<App />);
    await screen.findByRole('heading', { name: 'Your groups' });
    await act(async () => {});
    expect(screen.queryByRole('heading', { name: title })).toBeNull();
    expect(asked(calls)).toBe(false);
  });
});

describe('home tiles', () => {
  const trip = 'did:plc:trip00000000000000000000';
  const home = (groups: { did: string; displayName?: string }[], extra: Record<string, { status?: number; json: unknown }> = {}) =>
    mockApi({
      'GET /api/me': { json: { did: alice, handle: 'alice.test' } },
      'GET /api/groups': { json: { groups } },
      [`GET /api/summary?since=${encodeURIComponent(monthStart())}`]: { json: { groups: [] } },
      'GET /api/invites': { json: { invites: [] } },
      'GET /api/connections': { json: { connections: [] } },
      ...extra
    });
  const back = (search: string, connecting: string | null = trip) => {
    if (connecting) sessionStorage.setItem('afterm.connecting', connecting);
    window.history.replaceState(null, '', `/${search}`);
    vi.stubGlobal('location', { ...location, assign, pathname: '/', search, href: document.URL });
  };
  const lookup = { [`GET /api/group-lookup?q=${encodeURIComponent(trip)}`]: {
    json: { did: trip, handle: 'trip.groups.example.com', host: 'pds.test', displayName: 'Trip', isGroup: true, connected: false }
  } };

  it('shows both tiles with no groups', async () => {
    home([]);
    render(<App />);
    expect(await screen.findByText('No groups yet.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start a new group' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: 'Connect a group' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('link', { name: 'Start one' })).toBeNull();
  });

  it('opens the connect tile with the not-a-member message after the redirect', async () => {
    back(`?error=notMember&group=${encodeURIComponent(trip)}`);
    home([], lookup);
    render(<App />);
    expect(await screen.findByText('You’re not in Trip.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect a group' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(new URL(document.URL).search).toBe('');
    expect(sessionStorage.getItem('afterm.connecting')).toBeNull();
  });

  it('shows try again after an unfinished sign-in', async () => {
    back(`?error=groupSignIn&group=${encodeURIComponent(trip)}`);
    const calls = home([], {
      ...lookup,
      [`POST /api/groups/${encodeURIComponent(trip)}/connect`]: { json: { url: 'https://pds.test/authorize' } }
    });
    render(<App />);
    expect(await screen.findByText('You didn’t finish signing in to pds.test, so Trip isn’t connected.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/authorize'));
    expect(calls.find((c) => c.key.startsWith('POST'))!.body).toEqual({ from: 'groups' });
    expect(new URL(document.URL).search).toBe('');
  });

  it('opens the connect tile for a new group that still needs its setup', async () => {
    back(`?error=groupNotReady&group=${encodeURIComponent(trip)}`);
    const calls = home([], {
      ...lookup,
      [`POST /api/groups/${encodeURIComponent(trip)}/connect`]: { json: { url: 'https://pds.test/authorize' } }
    });
    render(<App />);
    expect(await screen.findByText('Trip was created, but it isn’t connected yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/authorize'));
    expect(calls.filter((c) => c.key.startsWith('POST')).map((c) => c.body)).toEqual([{ from: 'groups', setup: true }]);
  });

  it.each([
    ['notMember', 'You’re not in', 'You are not a member of this group.'],
    ['groupNotReady', 'Try again', 'Your new group was created, but it isn’t connected yet.'],
    ['groupSignIn', 'Try again', 'You didn’t finish signing in to the group’s host, so it isn’t connected.']
  ])('tells %s only as a plain banner for a group this tab did not try to connect', async (code, text, banner) => {
    const evil = 'did:web:evil.example';
    back(`?error=${code}&group=${encodeURIComponent(evil)}`, null);
    const calls = home([{ did: group, displayName: 'Flat' }]);
    render(<App />);
    expect((await screen.findAllByText('Flat')).length).toBeGreaterThan(0);
    expect(screen.queryByText(new RegExp(text))).toBeNull();
    expect(screen.queryByText(/evil\.example/)).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe(banner);
    expect(screen.getByRole('button', { name: 'Connect a group' }).getAttribute('aria-expanded')).toBe('false');
    expect(calls.some((c) => c.key.includes('group-lookup'))).toBe(false);
  });

  it('names no group for a redirect about another group than the one this tab tried', async () => {
    back(`?error=groupSignIn&group=${encodeURIComponent('did:web:evil.example')}`);
    home([]);
    render(<App />);
    expect(await screen.findByText('No groups yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    await waitFor(() => expect(sessionStorage.getItem('afterm.connecting')).toBeNull());
  });

  it('marks the newly connected card', async () => {
    back(`?connected=${encodeURIComponent(trip)}`);
    home([{ did: group, displayName: 'Flat' }, { did: trip, displayName: 'Trip' }]);
    render(<App />);
    const card = (name: string) =>
      screen.getAllByText(name).map((e) => e.closest('.group-card')).find(Boolean)!;
    await waitFor(() => expect(card('Trip')).toBeTruthy());
    expect(card('Trip').classList.contains('card-new')).toBe(true);
    expect(card('Flat').classList.contains('card-new')).toBe(false);
    expect(new URL(document.URL).search).toBe('');
  });
});

describe('assistants page', () => {
  const signedOut = () => mockApi({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
  const url = `${window.location.origin}/mcp`;
  const clipboard = (writeText: (s: string) => Promise<void>) =>
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });

  it('shows the connector url and the steps per assistant, signed out', async () => {
    signedOut();
    at('/assistants');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Use Afterm.at from your AI assistant' })).toBeTruthy();
    expect(screen.getByText(url).tagName).toBe('CODE');
    expect(screen.getByRole('heading', { level: 2, name: 'Claude' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'ChatGPT' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Connected assistants/ }).getAttribute('href')).toBe('/settings');
    expect(screen.queryByLabelText(/handle/i)).toBeNull();
  });

  it('routes with a trailing slash', async () => {
    signedOut();
    at('/assistants/');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Use Afterm.at from your AI assistant' })).toBeTruthy();
  });

  it('copies the connector url', async () => {
    const writeText = vi.fn(async () => {});
    clipboard(writeText);
    signedOut();
    at('/assistants');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));
    expect(await screen.findByRole('status')).toHaveProperty('textContent', 'Copied');
    expect(writeText).toHaveBeenCalledWith(url);
  });

  it('asks to copy by hand when the clipboard is refused', async () => {
    clipboard(async () => {
      throw new Error('denied');
    });
    signedOut();
    at('/assistants');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));
    expect(await screen.findByRole('status')).toHaveProperty('textContent', 'Select and copy it');
    expect(screen.getByText(url)).toBeTruthy();
  });

  it('is advertised on the landing page', async () => {
    signedOut();
    render(<App />);
    expect(await screen.findByRole('heading', { level: 2, name: 'Works with ChatGPT and Claude' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /How to connect/ }).getAttribute('href')).toBe('/assistants');
  });

  it('reads in spanish', async () => {
    browserLanguages(['es-AR']);
    signedOut();
    at('/assistants');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Usá Afterm.at desde tu asistente de IA' })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\bowner\b/i);
  });
});

describe('privacy policy', () => {
  it('opens signed out, in the browser language, with the contact address as a mail link', async () => {
    browserLanguages(['es-AR']);
    at('/privacy');
    mockApi({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Política de privacidad' })).toBeTruthy();
    const mail = screen.getAllByRole('link', { name: 'privacy@afterm.at' });
    expect(mail[0]!.getAttribute('href')).toBe('mailto:privacy@afterm.at');
    expect(screen.queryByLabelText(/usuario|handle/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Assistants (ChatGPT, Claude)' })).toBeTruthy();
    expect(screen.getByText('afterm_session').tagName).toBe('CODE');
  });

  it('explains the search for groups on other hosts', async () => {
    browserLanguages(['es-AR']);
    at('/privacy');
    mockApi({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
    render(<App />);
    expect(await screen.findByRole('heading', { level: 2, name: 'Encontrar tus grupos en otros servidores' })).toBeTruthy();
    expect(screen.getByText(/Otros servidores de grupos/)).toBeTruthy();
    expect(screen.getByText('Última actualización: 19 de diciembre de 2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Finding your groups on other hosts' })).toBeTruthy();
    expect(screen.getByText(/directory\.nbaglivo\.dev/)).toBeTruthy();
    expect(screen.getByText(/Other group hosts/)).toBeTruthy();
    expect(screen.getByText('Whether you asked us to find your groups on other hosts.')).toBeTruthy();
    expect(screen.getByText('Last updated 19 December 2026')).toBeTruthy();
    const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titles.indexOf('Finding your groups on other hosts')).toBe(titles.indexOf('Assistants (ChatGPT, Claude)') + 1);
  });

  it('opens signed in too, without the app around it', async () => {
    at('/privacy');
    mockApi({ 'GET /api/me': { json: { did: alice, handle: 'alice.test' } } });
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Privacy policy' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: /groups/i })).toBeNull();
  });

  it('is linked from the sign-in page', async () => {
    mockApi({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
    render(<App />);
    expect((await screen.findByRole('link', { name: 'Privacy' })).getAttribute('href')).toBe('/privacy');
  });

  it('privacy policy mentions servers and traces', async () => {
    browserLanguages(['es-AR']);
    at('/privacy');
    mockApi({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Política de privacidad' })).toBeTruthy();
    expect(document.body.textContent).toContain('Nuestros servidores están en Núremberg');
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(document.body.textContent).toContain('Our servers are in Nuremberg');
    expect(document.body.textContent).toContain('traces of how each request was handled');
  });
});

describe('support page', () => {
  it('opens signed out, with mail and in-app links', async () => {
    at('/support');
    mockApi({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Help and support' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'support@afterm.at' }).getAttribute('href')).toBe('mailto:support@afterm.at');
    expect(screen.getByRole('link', { name: 'Connect ChatGPT or Claude' }).getAttribute('href')).toBe('/assistants');
    expect(screen.getByRole('link', { name: 'privacy policy' }).getAttribute('href')).toBe('/privacy');
    expect(screen.getByText('https://afterm.at/mcp').tagName).toBe('CODE');
    fireEvent.click(screen.getByRole('button', { name: 'Español' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Ayuda y soporte' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Conectá ChatGPT o Claude' }).getAttribute('href')).toBe('/assistants');
  });

  it('is linked from the sign-in page footer', async () => {
    mockApi({ 'GET /api/me': { status: 401, json: { error: 'AuthRequired' } } });
    render(<App />);
    expect((await screen.findByRole('link', { name: 'Help' })).getAttribute('href')).toBe('/support');
  });
});
