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
beforeEach(() => {
  window.history.replaceState(null, '', `/groups/${encodeURIComponent(group)}`);
  vi.stubGlobal('location', { ...window.location, assign, pathname: `/groups/${encodeURIComponent(group)}` });
  vi.stubGlobal('confirm', () => true);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const routes = (extra = {}) => ({
  'GET /api/me': { json: { did: alice } },
  [`GET ${G}`]: { json: view },
  ...extra
});

describe('group page', () => {
  it('shows balances and simplified transfers per currency', async () => {
    mockApi(routes());
    render(<App />);
    const balances = await screen.findByRole('region', { name: /balances/i });
    expect(within(balances).getByText('6.00 EUR')).toBeTruthy();
    expect(within(balances).getAllByText(/@bob.test pays @alice.test/)).toHaveLength(1);
    expect(within(balances).getAllByText('3.00 EUR').length).toBeGreaterThanOrEqual(2);
  });

  it('previews an equal split live and adds the expense, payer defaulting to me', async () => {
    const calls = mockApi(routes({ [`POST ${G}/expenses`]: { status: 201, json: { uri: 'x' } } }));
    render(<App />);
    const form = await screen.findByRole('form', { name: /add an expense/i });
    fireEvent.change(within(form).getByLabelText(/^title/i), { target: { value: 'Dinner' } });
    fireEvent.change(within(form).getByLabelText(/^amount/i), { target: { value: '10' } });
    expect(within(form).getByText('3.34 EUR')).toBeTruthy();
    expect(within(form).getAllByText('3.33 EUR')).toHaveLength(2);
    expect((within(form).getByLabelText(/paid by/i) as HTMLSelectElement).value).toBe(alice);
    fireEvent.click(within(form).getByRole('button', { name: /add expense/i }));
    await waitFor(() => expect(calls.some((c) => c.key === `POST ${G}/expenses`)).toBe(true));
    expect(calls.find((c) => c.key === `POST ${G}/expenses`)!.body).toMatchObject({
      title: 'Dinner',
      amount: 1000,
      currency: 'EUR',
      paidBy: alice,
      split: { $type: 'at.afterm.expense#equal', participants: [alice, bob, carol] }
    });
  });

  it('blocks percentages that do not add up to 100%', async () => {
    mockApi(routes());
    render(<App />);
    const form = await screen.findByRole('form', { name: /add an expense/i });
    fireEvent.change(within(form).getByLabelText(/^title/i), { target: { value: 'Hotel' } });
    fireEvent.change(within(form).getByLabelText(/^amount/i), { target: { value: '100' } });
    fireEvent.change(within(form).getByLabelText(/split/i), { target: { value: 'percent' } });
    fireEvent.change(within(form).getByLabelText('% @alice.test'), { target: { value: '50' } });
    expect(within(form).getByText(/add up to exactly 100%/)).toBeTruthy();
    expect((within(form).getByRole('button', { name: /add expense/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('records a payment between two other members', async () => {
    const calls = mockApi(routes({ [`POST ${G}/payments`]: { status: 201, json: { uri: 'y' } } }));
    render(<App />);
    const form = await screen.findByRole('form', { name: /record a payment/i });
    fireEvent.change(within(form).getByLabelText(/^from/i), { target: { value: bob } });
    fireEvent.change(within(form).getByLabelText(/^to/i), { target: { value: carol } });
    fireEvent.change(within(form).getByLabelText(/^amount/i), { target: { value: '3' } });
    fireEvent.click(within(form).getByRole('button', { name: /record payment/i }));
    await waitFor(() => expect(calls.some((c) => c.key === `POST ${G}/payments`)).toBe(true));
    expect(calls.find((c) => c.key === `POST ${G}/payments`)!.body).toEqual({
      from: bob,
      to: carol,
      amount: 300,
      currency: 'EUR'
    });
  });

  it('edits and deletes an item, and shows its history', async () => {
    const calls = mockApi(
      routes({
        [`PUT ${G}/items`]: { status: 201, json: {} },
        [`DELETE ${G}/items`]: { status: 201, json: {} }
      })
    );
    render(<App />);
    const row = (await screen.findByText('Taxi')).closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: /history/i }));
    const history = await screen.findByRole('region', { name: /history/i });
    expect(within(history).getByText(/created by @alice.test/i)).toBeTruthy();
    expect(within(history).getByText(/edited by @bob.test/i)).toBeTruthy();

    fireEvent.click(within(row).getByRole('button', { name: /edit/i }));
    const form = await screen.findByRole('form', { name: /edit expense/i });
    expect((within(form).getByLabelText(/^amount/i) as HTMLInputElement).value).toBe('9.00');
    fireEvent.change(within(form).getByLabelText(/^amount/i), { target: { value: '12' } });
    fireEvent.click(within(form).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(calls.some((c) => c.key === `PUT ${G}/items`)).toBe(true));
    expect(calls.find((c) => c.key === `PUT ${G}/items`)!.body).toMatchObject({ uri, amount: 1200, paidBy: alice });

    fireEvent.click(within(row).getByRole('button', { name: /delete/i }));
    await waitFor(() => expect(calls.some((c) => c.key === `DELETE ${G}/items`)).toBe(true));
    expect(calls.find((c) => c.key === `DELETE ${G}/items`)!.body).toEqual({ uri });
  });
});
