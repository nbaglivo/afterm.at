import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectGroup } from './ConnectGroup.tsx';
import { CreateGroupForm } from './CreateGroupForm.tsx';
import { GroupTiles } from './GroupTiles.tsx';
import { memoryStorage } from './test-util.ts';

const flatmates = 'did:plc:flatmates00000000000000';
const hikers = 'did:plc:hikers0000000000000000000';
const lookupKey = (q: string) => `GET /api/group-lookup?q=${encodeURIComponent(q)}`;
const found = (did: string, displayName: string, extra: object = {}) => ({
  json: { did, handle: `${displayName.toLowerCase()}.groups.example.com`, host: 'pds.test', displayName, isGroup: true, connected: false, ...extra }
});

type Answer = { status?: number; json: unknown };
const assign = vi.fn();
let calls: { key: string; body: unknown }[] = [];

/** Answers fetch by "METHOD /path"; an answer can be a promise, to answer late. */
function fakeFetch(routes: Record<string, Answer | Promise<Answer>>) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${input}`;
      if (key === 'GET /api/host' && !(key in routes)) {
        return { ok: true, status: 200, json: async () => ({ handleDomain: '.groups.example.com' }) };
      }
      calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const r = (await routes[key]) ?? { status: 500, json: { error: 'NotMocked' } };
      const status = r.status ?? 200;
      return { ok: status < 400, status, json: async () => r.json };
    })
  );
}

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));

function openConnect() {
  fireEvent.click(screen.getByRole('button', { name: 'Connect a group' }));
  return screen.getByLabelText('Its handle or a link to it') as HTMLInputElement;
}
const type = (field: HTMLInputElement, value: string) => fireEvent.change(field, { target: { value } });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  memoryStorage('sessionStorage');
  vi.stubGlobal('location', { ...window.location, assign });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  assign.mockReset();
});

describe('group tiles', () => {
  it('opens one tile and hides the other', () => {
    fakeFetch({});
    const { container } = render(<GroupTiles groups={[]} />);
    const connect = screen.getByRole('button', { name: 'Connect a group' });
    expect(connect.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(connect);
    expect(connect.getAttribute('aria-expanded')).toBe('true');
    const start = screen.getByRole('button', { name: 'Start a new group' });
    expect(start.closest('.add-slot')!.classList.contains('gone')).toBe(true);
    expect(connect.closest('.add-slot')!.classList.contains('gone')).toBe(false);
    expect(container.querySelectorAll('.add-slot.gone')).toHaveLength(1);
  });

  it('asks whether the group is missing before the tile opens', () => {
    fakeFetch({});
    render(<GroupTiles groups={[]} />);
    const connect = screen.getByRole('button', { name: /Connect a group/ });
    expect(connect.textContent).toContain('Don’t see your group? Connect it with its handle.');
  });

  it('says which groups show up without connecting', async () => {
    fakeFetch({});
    render(<GroupTiles groups={[]} />);
    openConnect();
    await settle();
    expect(
      screen.getByText('We show you groups hosted on groups.example.com automatically.')
    ).toBeTruthy();
  });

  it('looks the group up after 400 ms and shows the preview', async () => {
    fakeFetch({ [lookupKey('flatmates.groups.example.com')]: found(flatmates, 'Flatmates') });
    render(<GroupTiles groups={[]} />);
    type(openConnect(), 'flatmates.groups.example.com');
    await advance(399);
    expect(calls).toHaveLength(0);
    await advance(1);
    await settle();
    expect(calls.map((c) => c.key)).toEqual([lookupKey('flatmates.groups.example.com')]);
    expect(screen.getByText('Flatmates')).toBeTruthy();
    expect(screen.getByText('on pds.test')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy();
  });

  it('says it is looking while the lookup is out, in a live region', async () => {
    let answer!: (a: Answer) => void;
    fakeFetch({ [lookupKey('flatmates.groups.example.com')]: new Promise<Answer>((r) => (answer = r)) });
    render(<GroupTiles groups={[]} />);
    type(openConnect(), 'flatmates.groups.example.com');
    await advance(399);
    expect(screen.queryByText('Looking…')).toBeNull();
    await advance(1);
    const pending = screen.getByText('Looking…');
    expect(pending.closest('[aria-live="polite"]')).toBeTruthy();
    expect(pending.closest('.group-preview-skeleton')).toBeTruthy();
    answer(found(flatmates, 'Flatmates'));
    await settle();
    expect(screen.queryByText('Looking…')).toBeNull();
    expect(screen.getByText('Flatmates').closest('[aria-live="polite"]')).toBeTruthy();
  });

  it('waits for 3 characters', async () => {
    fakeFetch({});
    render(<GroupTiles groups={[]} />);
    type(openConnect(), 'fl');
    await advance(1000);
    expect(calls).toHaveLength(0);
  });

  it('ignores an older lookup that answers last', async () => {
    let answerFirst!: (a: Answer) => void;
    fakeFetch({
      [lookupKey('flatmates.groups.example.com')]: new Promise<Answer>((r) => (answerFirst = r)),
      [lookupKey('hikers.groups.example.com')]: found(hikers, 'Hikers')
    });
    render(<GroupTiles groups={[]} />);
    const field = openConnect();
    type(field, 'flatmates.groups.example.com');
    await advance(400);
    type(field, 'hikers.groups.example.com');
    await advance(400);
    await settle();
    expect(screen.getByText('Hikers')).toBeTruthy();
    answerFirst(found(flatmates, 'Flatmates'));
    await settle();
    expect(calls).toHaveLength(2);
    expect(screen.getByText('Hikers')).toBeTruthy();
    expect(screen.queryByText('Flatmates')).toBeNull();
  });

  it('shows Open for a group already connected', async () => {
    fakeFetch({ [lookupKey('flatmates.groups.example.com')]: found(flatmates, 'Flatmates', { connected: true }) });
    render(<GroupTiles groups={[]} />);
    type(openConnect(), 'flatmates.groups.example.com');
    await advance(400);
    await settle();
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe(`/groups/${encodeURIComponent(flatmates)}`);
    expect(screen.getByText('Already in your groups')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
  });

  it('notes an account that is not a group but keeps Connect', async () => {
    fakeFetch({ [lookupKey('alice.example.com')]: found('did:plc:alice', 'Alice', { isGroup: false }) });
    render(<GroupTiles groups={[]} />);
    type(openConnect(), 'alice.example.com');
    await advance(400);
    await settle();
    expect(screen.getByText('This doesn’t look like a group')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy();
  });

  it('says no group answers', async () => {
    fakeFetch({ [lookupKey('nobody.example.com')]: { status: 404, json: { error: 'GroupNotFound' } } });
    render(<GroupTiles groups={[]} />);
    type(openConnect(), 'nobody.example.com');
    await advance(400);
    await settle();
    expect(
      screen.getByText(
        'No group answers to nobody.example.com. Check the spelling, or ask someone in the group for its handle.'
      )
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
  });

  it('says the host did not answer', async () => {
    fakeFetch({ [lookupKey('flatmates.groups.example.com')]: { status: 502, json: { error: 'UpstreamFailure' } } });
    render(<GroupTiles groups={[]} />);
    type(openConnect(), 'flatmates.groups.example.com');
    await advance(400);
    await settle();
    expect(screen.getByText('The group host did not answer. Try again.')).toBeTruthy();
  });

  it('connects from the tiles', async () => {
    fakeFetch({
      [lookupKey('flatmates.groups.example.com')]: found(flatmates, 'Flatmates'),
      [`POST /api/groups/${encodeURIComponent(flatmates)}/connect`]: { json: { url: 'https://pds.test/authorize' } }
    });
    render(<GroupTiles groups={[]} />);
    type(openConnect(), 'flatmates.groups.example.com');
    await advance(400);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await settle();
    const post = calls.find((c) => c.key.startsWith('POST'))!;
    expect(post).toEqual({ key: `POST /api/groups/${encodeURIComponent(flatmates)}/connect`, body: { from: 'groups' } });
    expect(assign).toHaveBeenCalledWith('https://pds.test/authorize');
    expect(sessionStorage.getItem('afterm.connecting')).toBe(flatmates);
  });

  const connectKey = `POST /api/groups/${encodeURIComponent(flatmates)}/connect`;
  const posts = () => calls.filter((c) => c.key.startsWith('POST'));

  it('sends where it started', async () => {
    fakeFetch({
      [lookupKey('flatmates.groups.example.com')]: found(flatmates, 'Flatmates'),
      [connectKey]: { json: { url: 'https://pds.test/authorize' } },
      'POST /api/groups': { json: { group: hikers, url: 'https://pds.test/create' } }
    });
    const { unmount } = render(<ConnectGroup groups={[]} from="welcome-add" />);
    type(screen.getByLabelText('Its handle or a link to it') as HTMLInputElement, 'flatmates.groups.example.com');
    await advance(400);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await settle();
    expect(posts()).toEqual([{ key: connectKey, body: { from: 'welcome-add' } }]);
    expect(sessionStorage.getItem('afterm.connecting')).toBe(flatmates);
    unmount();

    render(<CreateGroupForm from="welcome-add" />);
    type(screen.getByLabelText('Group name') as HTMLInputElement, 'Hikers');
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await settle();
    expect(posts().at(-1)).toEqual({ key: 'POST /api/groups', body: { name: 'Hikers', handle: 'hikers', from: 'welcome-add' } });
    expect(assign).toHaveBeenLastCalledWith('https://pds.test/create');
    expect(sessionStorage.getItem('afterm.connecting')).toBe(hikers);
  });

  const show = (persisted: boolean) =>
    act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })));

  it('connects the group it created, never a second one, after coming back from the page cache', async () => {
    const hikersKey = `POST /api/groups/${encodeURIComponent(hikers)}/connect`;
    fakeFetch({
      'POST /api/groups': { json: { group: hikers, url: 'https://pds.test/create' } },
      [hikersKey]: { json: { url: 'https://pds.test/authorize' } }
    });
    render(<GroupTiles groups={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start a new group' }));
    type(screen.getByLabelText('Group name') as HTMLInputElement, ' Hikers ');
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await settle();
    show(false);
    expect((screen.getByRole('button', { name: 'Create a group' }) as HTMLButtonElement).disabled).toBe(true);
    show(true);
    const text = screen.getByText('Hikers was created, but it isn’t ready yet.');
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement!.contains(text)).toBe(true);
    expect(screen.queryByRole('button', { name: 'Create a group' })).toBeNull();
    const again = screen.getByRole('button', { name: 'Try again' }) as HTMLButtonElement;
    fireEvent.click(again);
    await settle();
    expect(posts().map((c) => [c.key, c.body])).toEqual([
      ['POST /api/groups', { name: 'Hikers', handle: 'hikers', from: 'groups' }],
      [hikersKey, { from: 'groups', setup: true }]
    ]);
    expect(assign).toHaveBeenLastCalledWith('https://pds.test/authorize');
    expect(sessionStorage.getItem('afterm.connecting')).toBe(hikers);
    // And once more.
    expect(again.disabled).toBe(true);
    show(true);
    expect(again.disabled).toBe(false);
  });

  it('offers to finish a group whose sign-in could not start, never to create it again', async () => {
    const hikersKey = `POST /api/groups/${encodeURIComponent(hikers)}/connect`;
    fakeFetch({ 'POST /api/groups': { json: { group: hikers } }, [hikersKey]: { json: { url: 'https://pds.test/authorize' } } });
    render(<CreateGroupForm from="groups" />);
    type(screen.getByLabelText('Group name') as HTMLInputElement, 'Hikers');
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await settle();
    expect(assign).not.toHaveBeenCalled();
    expect(document.activeElement!.contains(screen.getByText('Hikers was created, but it isn’t ready yet.'))).toBe(true);
    expect(screen.queryByRole('button', { name: 'Create a group' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(posts().map((c) => c.key)).toEqual(['POST /api/groups', hikersKey]);
    expect(assign).toHaveBeenCalledWith('https://pds.test/authorize');
  });

  it('goes back from a group that was not finished to an empty form', async () => {
    fakeFetch({ 'POST /api/groups': { json: { group: hikers } } });
    const { unmount } = render(<CreateGroupForm />);
    type(screen.getByLabelText('Group name') as HTMLInputElement, 'Hikers');
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    const name = screen.getByLabelText('Group name') as HTMLInputElement;
    expect(name.value).toBe('');
    expect((screen.getByLabelText(/^Handle/) as HTMLInputElement).value).toBe('');
    expect((screen.getByRole('button', { name: 'Create a group' }) as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(name);
    // Gone for good, also from the page cache or after a reload.
    show(true);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    unmount();
    render(<CreateGroupForm />);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('never creates it twice without storage either', async () => {
    vi.stubGlobal('sessionStorage', undefined);
    fakeFetch({ 'POST /api/groups': { json: { group: hikers, url: 'https://pds.test/create' } } });
    render(<CreateGroupForm from="groups" />);
    type(screen.getByLabelText('Group name') as HTMLInputElement, 'Hikers');
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await settle();
    show(true);
    expect(screen.getByText('Hikers was created, but it isn’t ready yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create a group' })).toBeNull();
  });

  it('shows an empty form once the group it created turns out to be connected', async () => {
    sessionStorage.setItem('afterm.createdGroup', JSON.stringify({ did: hikers, name: 'Hikers' }));
    fakeFetch({ 'GET /api/groups': { json: { groups: [{ did: hikers, connected: true }] } } });
    render(<CreateGroupForm />);
    expect(screen.getByText('Hikers was created, but it isn’t ready yet.')).toBeTruthy();
    await settle();
    expect(document.activeElement).toBe(screen.getByLabelText('Group name'));
    expect(sessionStorage.getItem('afterm.createdGroup')).toBeNull();
  });

  it('checks the handle with a pattern browsers accept', () => {
    fakeFetch({});
    render(<CreateGroupForm />);
    // Browsers compile it with the v flag, and ignore a pattern that doesn't.
    const pattern = new RegExp(`^(?:${(screen.getByLabelText(/^Handle/) as HTMLInputElement).pattern})$`, 'v');
    for (const ok of ['a', 'ski', 'ski-trip-2']) expect(pattern.test(ok)).toBe(true);
    for (const bad of ['-ski', 'ski-', 'Ski', 'ski.trip', 'ski\\trip']) expect(pattern.test(bad)).toBe(false);
  });

  it('tells when the group it created can’t be connected', async () => {
    fakeFetch({
      'POST /api/groups': { json: { group: hikers, url: 'https://pds.test/create' } },
      [`POST /api/groups/${encodeURIComponent(hikers)}/connect`]: { status: 500, json: { error: 'InternalError' } }
    });
    render(<CreateGroupForm from="groups" />);
    type(screen.getByLabelText('Group name') as HTMLInputElement, 'Hikers');
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await settle();
    show(true);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(screen.getByText('Something went wrong. Try again.').closest('[aria-live="polite"]')).toBeTruthy();
  });

  it('frees the form after coming back when the group was not created yet', async () => {
    fakeFetch({ 'POST /api/groups': new Promise<Answer>(() => {}) });
    render(<CreateGroupForm from="groups" />);
    const create = screen.getByRole('button', { name: 'Create a group' }) as HTMLButtonElement;
    type(screen.getByLabelText('Group name') as HTMLInputElement, 'Hikers');
    fireEvent.click(create);
    await settle();
    expect(create.disabled).toBe(true);
    show(true);
    expect(create.disabled).toBe(false);
    expect((screen.getByLabelText('Group name') as HTMLInputElement).value).toBe('Hikers');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('starts a group from the tiles', async () => {
    fakeFetch({ 'POST /api/groups': { json: { group: hikers, url: 'https://pds.test/create' } } });
    render(<GroupTiles groups={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start a new group' }));
    type(screen.getByLabelText('Group name') as HTMLInputElement, 'Hikers');
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await settle();
    expect(posts().map((c) => c.body)).toEqual([{ name: 'Hikers', handle: 'hikers', from: 'groups' }]);
  });

  it.each([
    ['named', found(flatmates, 'Flatmates'), 'Flatmates was created, but it isn’t ready yet.'],
    ['not found yet', { status: 404, json: { error: 'GroupNotFound' } }, 'Your new group was created, but it isn’t ready yet.']
  ])('retries a new group without creating it again: %s', async (_, lookup, text) => {
    fakeFetch({ [lookupKey(flatmates)]: lookup, [connectKey]: { json: { url: 'https://pds.test/authorize' } } });
    render(<ConnectGroup groups={[]} from="welcome-add" initial={{ open: 'connect', error: 'GroupNotReady', group: flatmates }} />);
    await settle();
    expect(screen.getByText(text).closest('[aria-live="polite"]')).toBeTruthy();
    // Its setup writes to the group.
    expect(screen.queryByText(/Nothing is added to the group/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(posts()).toEqual([{ key: connectKey, body: { from: 'welcome-add', setup: true } }]);
    expect(assign).toHaveBeenCalledWith('https://pds.test/authorize');
  });

  it.each([
    ['the new group typed again', flatmates, 'Flatmates', { from: 'groups', setup: true }],
    ['another group', hikers, 'Hikers', { from: 'groups' }]
  ])('sets up only the new group that was not ready: %s', async (_, did, name, body) => {
    const handle = `${name.toLowerCase()}.groups.example.com`;
    const key = `POST /api/groups/${encodeURIComponent(did)}/connect`;
    fakeFetch({
      [lookupKey(flatmates)]: found(flatmates, 'Flatmates'),
      [lookupKey(handle)]: found(did, name),
      [key]: { json: { url: 'https://pds.test/authorize' } }
    });
    render(<ConnectGroup groups={[]} from="groups" initial={{ open: 'connect', error: 'GroupNotReady', group: flatmates }} />);
    await settle();
    const field = screen.getByLabelText('Its handle or a link to it') as HTMLInputElement;
    type(field, '');
    type(field, handle);
    await advance(400);
    await settle();
    expect(screen.queryByText(/Nothing is added to the group/) === null).toBe('setup' in body);
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await settle();
    expect(posts()).toEqual([{ key, body }]);
  });
});
