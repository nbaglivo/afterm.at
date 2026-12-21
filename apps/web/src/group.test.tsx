import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { createdGroup } from './created-group.ts';
import { fakeTabs, memoryStorage, mockApi } from './test-util.ts';

const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const carol = 'did:plc:cccccccccccccccccccccccc';
const group = 'did:plc:group0000000000000000000';
const G = `/api/groups/${encodeURIComponent(group)}`;
const uri = `at:space/${group}/at.afterm.ledger/self/${group}/at.afterm.expense/3k1`;

const taxi = {
  $type: 'at.afterm.expense',
  title: 'Taxi',
  amount: 900,
  currency: 'EUR',
  paidBy: alice,
  split: { $type: 'at.afterm.expense#equal', participants: [alice, bob, carol] },
  createdBy: alice,
  createdAt: '2026-12-05T10:00:00.000Z'
};

const item = {
  kind: 'expense',
  uri,
  cid: 'bafy',
  versionCid: 'bafy-v2',
  current: taxi,
  deleted: false,
  createdBy: alice,
  createdAt: taxi.createdAt,
  updatedAt: '2026-12-05T11:00:00.000Z',
  history: [
    { uri, action: 'create', createdBy: alice, createdAt: taxi.createdAt, record: { ...taxi, amount: 600 } },
    { uri: 'r1', action: 'update', createdBy: bob, createdAt: '2026-12-05T11:00:00.000Z', record: taxi }
  ]
};

const view = {
  group: { did: group, displayName: 'Trip' },
  me: { did: alice, roles: ['member'], isAdmin: false },
  members: [alice, bob, carol].map((did) => ({ did, roles: ['member'] })),
  people: { [alice]: 'alice.test', [bob]: 'bob.test', [carol]: 'carol.test' },
  items: [item],
  confirmations: {},
  balances: { EUR: { [alice]: 600, [bob]: -300, [carol]: -300 } },
  transfers: [
    { currency: 'EUR', from: bob, to: alice, amount: 300 },
    { currency: 'EUR', from: carol, to: alice, amount: 300 }
  ]
};

const assign = vi.fn();
const at = (path: string) => {
  window.history.replaceState(null, '', path);
  const real = window.location;
  vi.stubGlobal('location', new Proxy(real, { get: (t, k) => (k === 'assign' ? assign : Reflect.get(t, k)) }));
};
const P = `/groups/${encodeURIComponent(group)}`;
beforeEach(() => {
  assign.mockClear();
  at(P);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const routes = (extra = {}) => ({
  'GET /api/me': { json: { did: alice } },
  'GET /api/groups': { json: { groups: [{ did: group, displayName: 'Trip' }] } },
  [`GET ${G}`]: { json: view },
  ...extra
});

describe('group page', () => {
  it('shows my balance, who owes me, and my side of each expense', async () => {
    mockApi(routes());
    render(<App />);
    const balances = await screen.findByRole('complementary', { name: /balances/i });
    expect(within(balances).getByText("You're owed in this group")).toBeTruthy();
    expect(within(balances).getByText('EUR 6,00')).toBeTruthy();
    expect(within(balances).getByText('bob owes you')).toBeTruthy();
    expect(within(balances).getByText('carol owes you')).toBeTruthy();
    const row = screen.getByRole('link', { name: 'Taxi' }).closest('tr')!;
    expect(within(row).getByText('you lent EUR 6,00')).toBeTruthy();
    expect(within(row).getByText('edited')).toBeTruthy();
  });

  it('lists what the others owe each other apart from me', async () => {
    mockApi(
      routes({
        [`GET ${G}`]: {
          json: { ...view, balances: { EUR: { [bob]: 300, [carol]: -300 } }, transfers: [{ currency: 'EUR', from: carol, to: bob, amount: 300 }] }
        }
      })
    );
    render(<App />);
    const balances = await screen.findByRole('complementary', { name: /balances/i });
    expect(within(balances).getByText('All square')).toBeTruthy();
    expect(within(balances).getByText('carol pays bob')).toBeTruthy();
  });
});

describe('a group not connected yet', () => {
  it('loads when it connects', async () => {
    const tabs = fakeTabs();
    let connected = false;
    const calls = mockApi(
      routes({
        'GET /api/groups': () => ({ json: { groups: [{ did: group, displayName: 'Trip', connected }] } }),
        [`GET ${G}`]: () => (connected ? { json: view } : { status: 403, json: { error: 'NotConnected' } }),
        [`POST ${G}/connect`]: { json: { url: 'https://pds.test/auth' } }
      })
    );
    render(<App />);
    const connect = await screen.findByRole('button', { name: 'Connect' });
    connect.focus();
    fireEvent.click(connect);
    expect(await screen.findByText('Waiting for you to approve it in the other tab')).toBeTruthy();
    expect(screen.getByText('Waiting for you to approve it in the other tab').closest('[aria-live="polite"]')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open again' })));
    expect(tabs.tabs.sent).toEqual(['https://pds.test/auth']);
    expect(calls.find((c) => c.key === `POST ${G}/connect`)!.body).toEqual({});
    expect(assign).not.toHaveBeenCalled();
    connected = true;
    await act(async () => tabs.tell({ group }));
    expect(await screen.findByRole('complementary', { name: /balances/i })).toBeTruthy();
    expect(calls.filter((c) => c.key === `GET ${G}`)).toHaveLength(2);
  });

  const connectThenLoad = async (before?: () => void) => {
    const tabs = fakeTabs();
    let connected = false;
    mockApi(
      routes({
        'GET /api/groups': () => ({ json: { groups: [{ did: group, displayName: 'Trip', connected }] } }),
        [`GET ${G}`]: () => (connected ? { json: view } : { status: 403, json: { error: 'NotConnected' } }),
        [`POST ${G}/connect`]: { json: { url: 'https://pds.test/auth' } }
      })
    );
    render(<App />);
    const connect = await screen.findByRole('button', { name: 'Connect' });
    connect.focus();
    fireEvent.click(connect);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open again' })));
    before?.();
    connected = true;
    await act(async () => tabs.tell({ group }));
    await screen.findByRole('complementary', { name: /balances/i });
  };

  it('takes the focus to its heading once it loads', async () => {
    await connectThenLoad();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Trip' })));
  });

  it('leaves the focus where the person took it', async () => {
    let elsewhere!: HTMLElement;
    await connectThenLoad(() => {
      elsewhere = screen.getAllByRole('link')[0]!;
      elsewhere.focus();
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(elsewhere);
  });

  it('doesn’t take the focus on an ordinary load', async () => {
    mockApi(routes());
    render(<App />);
    await screen.findByRole('complementary', { name: /balances/i });
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(document.body);
  });

  it('offers Connect again when the group is no longer connected', async () => {
    const tabs = fakeTabs();
    let connected = false;
    mockApi(
      routes({
        'GET /api/groups': () => ({ json: { groups: [{ did: group, displayName: 'Trip', connected }] } }),
        // Its session is lost again before the page loads.
        [`GET ${G}`]: { status: 403, json: { error: 'NotConnected' } },
        [`POST ${G}/connect`]: { json: { url: 'https://pds.test/auth' } }
      })
    );
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
    await screen.findByText('Waiting for you to approve it in the other tab');
    connected = true;
    await act(async () => tabs.tell({ group }));
    expect(await screen.findByRole('button', { name: 'Connect' })).toBeTruthy();
    expect(screen.queryByText('Waiting for you to approve it in the other tab')).toBeNull();
  });
});

describe('a group created here', () => {
  beforeEach(() => memoryStorage('sessionStorage'));

  it.each([
    ['keeps one whose setup isn’t done', true],
    ['forgets one that is done', false]
  ])('%s once it opens', async (_, unready) => {
    createdGroup.set({ did: group, displayName: 'Trip', ...(unready ? { unready: true as const } : {}) }, 'groups');
    const calls = mockApi(routes());
    render(<App />);
    await screen.findByRole('complementary', { name: /balances/i });
    await waitFor(() => expect(calls.some((c) => c.key === `GET ${G}`)).toBe(true));
    expect(createdGroup.find(group) !== undefined).toBe(unready);
  });
});

describe('avatars', () => {
  it('shows real pictures in the member stack and the sidebar', async () => {
    mockApi(
      routes({
        'GET /api/me': { json: { did: alice, handle: 'alice.test', avatar: 'https://cdn.test/me.jpg' } },
        [`GET ${G}`]: { json: { ...view, avatars: { [alice]: 'https://cdn.test/alice.jpg' } } }
      })
    );
    const { container } = render(<App />);
    await screen.findByRole('complementary', { name: /balances/i });
    const stack = [...container.querySelectorAll('.avatar-stack .avatar')];
    expect(stack.map((a) => a.querySelector('img')?.getAttribute('src') ?? null)).toEqual(['https://cdn.test/alice.jpg', null, null]);
    expect(container.querySelector('.me .avatar img')?.getAttribute('src')).toBe('https://cdn.test/me.jpg');
  });
});

describe('add expense', () => {
  beforeEach(() => at(`${P}/expenses/new`));

  it('previews an equal split live and saves the expense, payer defaulting to me', async () => {
    const calls = mockApi(routes({ [`POST ${G}/expenses`]: { status: 201, json: { uri: 'x' } } }));
    render(<App />);
    const form = await screen.findByRole('form', { name: /add an expense/i });
    fireEvent.change(within(form).getByLabelText(/^description/i), { target: { value: 'Dinner' } });
    fireEvent.change(within(form).getByLabelText(/^amount/i), { target: { value: '10' } });
    expect(within(form).getByText('EUR 3,34')).toBeTruthy();
    expect(within(form).getAllByText('EUR 3,33')).toHaveLength(2);
    expect(within(form).getByRole('button', { name: 'You' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(form).getByRole('button', { name: /save expense/i }));
    await waitFor(() => expect(calls.some((c) => c.key === `POST ${G}/expenses`)).toBe(true));
    expect(calls.find((c) => c.key === `POST ${G}/expenses`)!.body).toMatchObject({
      title: 'Dinner',
      amount: 1000,
      currency: 'EUR',
      paidBy: alice,
      split: { $type: 'at.afterm.expense#equal', participants: [alice, bob, carol] }
    });
    await waitFor(() => expect(location.pathname).toBe(P));
  });

  it('lets another member be the payer and leaves someone out', async () => {
    const calls = mockApi(routes({ [`POST ${G}/expenses`]: { status: 201, json: { uri: 'x' } } }));
    render(<App />);
    const form = await screen.findByRole('form', { name: /add an expense/i });
    fireEvent.change(within(form).getByLabelText(/^description/i), { target: { value: 'Tickets' } });
    fireEvent.change(within(form).getByLabelText(/^amount/i), { target: { value: '8' } });
    fireEvent.click(within(form).getByRole('button', { name: 'bob' }));
    fireEvent.click(within(form).getByRole('checkbox', { name: /carol/i }));
    expect(within(form).getByText('2 of 3')).toBeTruthy();
    fireEvent.click(within(form).getByRole('button', { name: /save expense/i }));
    await waitFor(() => expect(calls.some((c) => c.key === `POST ${G}/expenses`)).toBe(true));
    expect(calls.find((c) => c.key === `POST ${G}/expenses`)!.body).toMatchObject({
      paidBy: bob,
      split: { $type: 'at.afterm.expense#equal', participants: [alice, bob] }
    });
  });

  it('blocks percentages that do not add up to 100%', async () => {
    mockApi(routes());
    render(<App />);
    const form = await screen.findByRole('form', { name: /add an expense/i });
    fireEvent.change(within(form).getByLabelText(/^description/i), { target: { value: 'Hotel' } });
    fireEvent.change(within(form).getByLabelText(/^amount/i), { target: { value: '100' } });
    fireEvent.click(within(form).getByRole('button', { name: 'By %' }));
    fireEvent.change(within(form).getByLabelText('% @alice.test'), { target: { value: '50' } });
    expect(within(form).getByText(/add up to exactly 100%/)).toBeTruthy();
    expect((within(form).getByRole('button', { name: /save expense/i }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('settle up', () => {
  beforeEach(() => at(`${P}/settle`));

  it('records the payment that clears what someone owes me', async () => {
    const calls = mockApi(routes({ [`POST ${G}/payments`]: { status: 201, json: { uri: 'y' } } }));
    render(<App />);
    expect(await screen.findByText('bob pays you')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /carol/i }));
    expect(screen.getByText('carol pays you')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Record EUR\u00a03,00 payment' }));
    await waitFor(() => expect(calls.some((c) => c.key === `POST ${G}/payments`)).toBe(true));
    expect(calls.find((c) => c.key === `POST ${G}/payments`)!.body).toEqual({ from: carol, to: alice, amount: 300, currency: 'EUR' });
  });

  it('records a payment between two other members', async () => {
    const calls = mockApi(routes({ [`POST ${G}/payments`]: { status: 201, json: { uri: 'y' } } }));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /record a different payment/i }));
    const form = screen.getByRole('form', { name: /record a payment/i });
    fireEvent.change(within(form).getByLabelText(/^from/i), { target: { value: bob } });
    fireEvent.change(within(form).getByLabelText(/^to/i), { target: { value: carol } });
    fireEvent.change(within(form).getByLabelText(/^amount/i), { target: { value: '3' } });
    fireEvent.click(within(form).getByRole('button', { name: /record payment/i }));
    await waitFor(() => expect(calls.some((c) => c.key === `POST ${G}/payments`)).toBe(true));
    expect(calls.find((c) => c.key === `POST ${G}/payments`)!.body).toEqual({ from: bob, to: carol, amount: 300, currency: 'EUR' });
  });
});

describe('an item', () => {
  it('opens from the table, shows its history, saves an edit and deletes', async () => {
    const calls = mockApi(
      routes({
        [`PUT ${G}/items`]: { status: 201, json: {} },
        [`DELETE ${G}/items`]: { status: 201, json: {} }
      })
    );
    render(<App />);
    fireEvent.click(await screen.findByRole('link', { name: 'Taxi' }));
    const history = await screen.findByRole('region', { name: /history/i });
    expect(within(history).getByText(/created by @alice.test/i)).toBeTruthy();
    expect(within(history).getByText(/edited by @bob.test/i)).toBeTruthy();

    const form = screen.getByRole('form', { name: /edit expense/i });
    expect((within(form).getByLabelText(/^amount/i) as HTMLInputElement).value).toBe('9.00');
    fireEvent.change(within(form).getByLabelText(/^amount/i), { target: { value: '12' } });
    fireEvent.click(within(form).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(calls.some((c) => c.key === `PUT ${G}/items`)).toBe(true));
    expect(calls.find((c) => c.key === `PUT ${G}/items`)!.body).toMatchObject({ uri, amount: 1200, paidBy: alice });

    fireEvent.click(await screen.findByRole('link', { name: 'Taxi' }));
    fireEvent.click(await screen.findByRole('button', { name: /delete/i }));
    let dialog = screen.getByRole('dialog', { name: /delete this expense/i });
    expect(within(dialog).getByText(/deleted by you/i)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: /keep it/i }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.some((c) => c.key === `DELETE ${G}/items`)).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /delete/i }));
    dialog = screen.getByRole('dialog', { name: /delete this expense/i });
    fireEvent.click(within(dialog).getByRole('button', { name: /^delete$/i }));
    await waitFor(() => expect(calls.some((c) => c.key === `DELETE ${G}/items`)).toBe(true));
    expect(calls.find((c) => c.key === `DELETE ${G}/items`)!.body).toEqual({ uri });
  });
});

describe('confirmations', () => {
  const other = (n: number, extra = {}) => ({
    ...item,
    uri: `${uri}-${n}`,
    versionCid: `cid-${n}`,
    current: { ...taxi, title: `Item ${n}` },
    history: [],
    ...extra
  });
  const payment = {
    ...other(9),
    kind: 'payment',
    current: { $type: 'at.afterm.payment', from: bob, to: alice, amount: 300, currency: 'EUR', createdBy: bob, createdAt: taxi.createdAt }
  };
  const confirmed = other(1);
  const unconfirmed = other(2);
  const changed = other(3);
  const removed = other(4, { deleted: true, current: null, history: [{ uri: 'h', action: 'delete', createdBy: bob, createdAt: taxi.createdAt, record: { ...taxi, title: 'Item 4' } }] });
  const confirmations = {
    [confirmed.uri]: { mine: null, waiting: [] },
    [unconfirmed.uri]: { mine: 'unconfirmed', waiting: [bob, carol] },
    [changed.uri]: { mine: 'changed', waiting: [] },
    [removed.uri]: { mine: 'removed', waiting: [] }
  };
  const withItems = (extra = {}) =>
    routes({ [`GET ${G}`]: { json: { ...view, items: [confirmed, unconfirmed, changed, removed, payment], confirmations } }, ...extra });
  const row = (name: string) => screen.getByRole('link', { name }).closest('tr') as HTMLElement;

  it('shows badges and buttons only on what is pending for me', async () => {
    mockApi(withItems());
    render(<App />);
    await screen.findByRole('link', { name: 'Item 2' });
    expect(within(row('Item 2')).getByText('Unconfirmed')).toBeTruthy();
    expect(within(row('Item 2')).getByRole('button', { name: 'Confirm' })).toBeTruthy();
    expect(within(row('Item 3')).getByText('Changed')).toBeTruthy();
    expect(within(row('Item 3')).getByRole('button', { name: 'Confirm' })).toBeTruthy();
    expect(within(row('Item 4')).getByText('Removed')).toBeTruthy();
    expect(within(row('Item 4')).getByRole('button', { name: 'Acknowledge' })).toBeTruthy();
    expect(within(row('Item 1')).queryByRole('button')).toBeNull();
    expect(within(row('Item 1')).queryByText(/unconfirmed|changed|removed/i)).toBeNull();
    const pay = screen.getByText(/bob paid you/i).closest('tr') as HTMLElement;
    expect(within(pay).queryByRole('button')).toBeNull();
  });

  it('confirms with the version cid, then reloads the group', async () => {
    let loads = 0;
    const calls = mockApi(
      withItems({
        [`GET ${G}`]: () => (loads++, { json: { ...view, items: [unconfirmed], confirmations } }),
        [`POST ${G}/items/confirm`]: { json: { ok: true } }
      })
    );
    render(<App />);
    fireEvent.click(await within(await screen.findByRole('table')).findByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(loads).toBe(2));
    expect(calls.find((c) => c.key === `POST ${G}/items/confirm`)!.body).toEqual({ uri: unconfirmed.uri, cid: 'cid-2' });
  });

  it('reloads when the item changed meanwhile', async () => {
    let loads = 0;
    mockApi(
      withItems({
        [`GET ${G}`]: () => (loads++, { json: { ...view, items: [unconfirmed], confirmations } }),
        [`POST ${G}/items/confirm`]: { status: 409, json: { error: 'Changed' } }
      })
    );
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(loads).toBe(2));
  });

  // The group's people may not list me: the notice signs in with my own handle, or my DID without one.
  const consent = (me: object, path = P) => {
    vi.stubGlobal('location', { assign, pathname: path, search: '', hash: '' });
    const { [alice]: _, ...others } = view.people;
    return mockApi(
      routes({
        'GET /api/me': { json: me },
        [`GET ${G}`]: { json: { ...view, people: others, items: [confirmed, unconfirmed, changed, removed, payment], confirmations } },
        [`POST ${G}/items/confirm`]: { status: 403, json: { error: 'ConsentRequired' } },
        'POST /api/login': { json: { url: 'https://pds.test/auth' } }
      })
    );
  };
  const givePermission = async () => {
    const button = await screen.findByRole('button', { name: 'Give permission' });
    expect(button.hasAttribute('disabled')).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pds.test/auth'));
  };

  it('asks for permission on ConsentRequired and goes through login with my own handle', async () => {
    const calls = consent({ did: alice, handle: 'alice.test' });
    render(<App />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Confirm' }))[0]!);
    await givePermission();
    expect(calls.find((c) => c.key === 'POST /api/login')!.body).toEqual({ handle: 'alice.test' });
  });

  it('without a handle the permission button still works, with my DID', async () => {
    const calls = consent({ did: alice });
    render(<App />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Confirm' }))[0]!);
    await givePermission();
    expect(calls.find((c) => c.key === 'POST /api/login')!.body).toEqual({ handle: alice });
  });

  it('on the item page, asks for permission with my own handle', async () => {
    const calls = consent({ did: alice, handle: 'alice.test' }, `${P}/items/${encodeURIComponent(unconfirmed.uri)}`);
    at(`${P}/items/${encodeURIComponent(unconfirmed.uri)}`);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    await givePermission();
    expect(calls.find((c) => c.key === 'POST /api/login')!.body).toEqual({ handle: 'alice.test' });
  });

  it('lists who has not confirmed on the item page', async () => {
    mockApi(withItems());
    at(`${P}/items/${encodeURIComponent(unconfirmed.uri)}`);
    render(<App />);
    expect(await screen.findByText('Waiting on: bob, carol')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeTruthy();
  });
});

describe('group settings', () => {
  it('opens from the group page', async () => {
    mockApi(routes());
    render(<App />);
    const link = await screen.findByRole('link', { name: 'Group settings' });
    expect(link.getAttribute('href')).toBe(`${P}/settings`);
  });

  it("shows the group's DID and copies it", async () => {
    at(`${P}/settings`);
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    mockApi(routes());
    render(<App />);
    expect(await screen.findByText(group)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Group settings' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(group);
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Open console' })).toBeNull();
  });

  it('leaves the group after confirming, then goes home', async () => {
    vi.stubGlobal('location', { assign, pathname: `${P}/settings`, search: '', hash: '' });
    const calls = mockApi(routes({ [`POST /api/leave/${encodeURIComponent(group)}`]: { json: { ok: true } } }));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Leave group' }));
    const dialog = screen.getByRole('dialog', { name: 'Leave Trip?' });
    expect(within(dialog).getByText('You’ll leave the group on its host and it will disappear from Afterm.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
    expect(calls.map((c) => c.key)).toContain(`POST /api/leave/${encodeURIComponent(group)}`);
  });

  it('leaves nothing when the leave is cancelled', async () => {
    at(`${P}/settings`);
    const calls = mockApi(routes());
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Leave group' }));
    const dialog = screen.getByRole('dialog', { name: 'Leave Trip?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.some((c) => c.key.startsWith('POST /api/leave'))).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  it('links to the group host console when the group has one', async () => {
    at(`${P}/settings`);
    const manageUrl = 'https://host.test/g/trip.groups.test/settings';
    mockApi(routes({ [`GET ${G}`]: { json: { ...view, manageUrl } } }));
    render(<App />);
    const link = await screen.findByRole('link', { name: 'Open console' });
    expect(link.getAttribute('href')).toBe(manageUrl);
    expect(link.getAttribute('target')).toBe('_blank');
  });
});
