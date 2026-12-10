import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { mockApi } from './test-util.ts';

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
  at(P);
  vi.stubGlobal('confirm', () => true);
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
    expect(within(balances).getByText('6,00 €')).toBeTruthy();
    expect(within(balances).getByText('bob owes you')).toBeTruthy();
    expect(within(balances).getByText('carol owes you')).toBeTruthy();
    const row = screen.getByRole('link', { name: 'Taxi' }).closest('tr')!;
    expect(within(row).getByText('you lent 6,00 €')).toBeTruthy();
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
    expect(within(form).getByText('3,34 €')).toBeTruthy();
    expect(within(form).getAllByText('3,33 €')).toHaveLength(2);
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
    fireEvent.click(screen.getByRole('button', { name: 'Record 3,00\u00a0€ payment' }));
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
    await waitFor(() => expect(calls.some((c) => c.key === `DELETE ${G}/items`)).toBe(true));
    expect(calls.find((c) => c.key === `DELETE ${G}/items`)!.body).toEqual({ uri });
  });
});
