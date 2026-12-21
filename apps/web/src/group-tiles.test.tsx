import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GroupInfo } from './api.ts';
import { ApprovalsProvider, useApprovals } from './approvals.tsx';
import { ConnectGroup } from './ConnectGroup.tsx';
import { createdGroup } from './created-group.ts';
import { CreateGroupForm } from './CreateGroupForm.tsx';
import { GroupTiles } from './GroupTiles.tsx';
import { fakeTabs, memoryStorage } from './test-util.ts';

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
      if (key === 'GET /api/groups' && !(key in routes)) {
        const groups = listed.map((did) => ({ did, connected: true }));
        return { ok: true, status: 200, json: async () => ({ groups }) };
      }
      calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const r = (await routes[key]) ?? { status: 500, json: { error: 'NotMocked' } };
      const status = r.status ?? 200;
      return { ok: status < 400, status, json: async () => r.json };
    })
  );
}

let tabs: ReturnType<typeof fakeTabs>;
/** Answers fetch as `fakeFetch`, with /api/groups listing `listed` as connected. */
let listed: string[] = [];

/** The tiles or the form, inside the approvals as in the app. */
const tiles = () => render(<ApprovalsProvider><GroupTiles groups={[]} /></ApprovalsProvider>);
const connectForm = (props: { groups?: GroupInfo[]; offerOpen?: boolean; onStarted?: (did: string) => void } = {}) =>
  render(<ApprovalsProvider><ConnectGroup groups={props.groups ?? []} {...props} /></ApprovalsProvider>);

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
  createdGroup.clear();
  vi.stubGlobal('location', { ...window.location, assign });
  tabs = fakeTabs();
  listed = [];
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
    const { container } = tiles();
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
    tiles();
    const connect = screen.getByRole('button', { name: /Connect a group/ });
    expect(connect.textContent).toContain('Don’t see your group? Connect it with its handle.');
  });

  it('says which groups show up without connecting', async () => {
    fakeFetch({});
    tiles();
    openConnect();
    await settle();
    expect(
      screen.getByText('We show you groups hosted on groups.example.com automatically.')
    ).toBeTruthy();
  });

  it('looks the group up after 400 ms and shows the preview', async () => {
    fakeFetch({ [lookupKey('flatmates.groups.example.com')]: found(flatmates, 'Flatmates') });
    tiles();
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
    tiles();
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
    tiles();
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
    tiles();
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
    tiles();
    type(openConnect(), 'flatmates.groups.example.com');
    await advance(400);
    await settle();
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe(`/groups/${encodeURIComponent(flatmates)}`);
    expect(screen.getByText('Already in your groups')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
  });

  it('notes an account that is not a group but keeps Connect', async () => {
    fakeFetch({ [lookupKey('alice.example.com')]: found('did:plc:alice', 'Alice', { isGroup: false }) });
    tiles();
    type(openConnect(), 'alice.example.com');
    await advance(400);
    await settle();
    expect(screen.getByText('This doesn’t look like a group')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy();
  });

  it('says no group answers', async () => {
    fakeFetch({ [lookupKey('nobody.example.com')]: { status: 404, json: { error: 'GroupNotFound' } } });
    tiles();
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
    tiles();
    type(openConnect(), 'flatmates.groups.example.com');
    await advance(400);
    await settle();
    expect(screen.getByText('The group host did not answer. Try again.')).toBeTruthy();
  });

  const WAITING = 'Waiting for you to approve it in the other tab';

  it('connects from the tiles in a new tab', async () => {
    fakeFetch({
      [lookupKey('flatmates.groups.example.com')]: found(flatmates, 'Flatmates'),
      [`POST /api/groups/${encodeURIComponent(flatmates)}/connect`]: { json: { url: 'https://pds.test/authorize' } }
    });
    tiles();
    type(openConnect(), 'flatmates.groups.example.com');
    await advance(400);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await settle();
    const post = calls.find((c) => c.key.startsWith('POST'))!;
    expect(post).toEqual({ key: `POST /api/groups/${encodeURIComponent(flatmates)}/connect`, body: {} });
    expect(tabs.tabs.opened).toEqual(['/connecting?host=pds.test']);
    expect(tabs.tabs.sent).toEqual(['https://pds.test/authorize']);
    expect(assign).not.toHaveBeenCalled();
  });

  const connectKey = `POST /api/groups/${encodeURIComponent(flatmates)}/connect`;
  const posts = () => calls.filter((c) => c.key.startsWith('POST'));

  const hikersKey = `POST /api/groups/${encodeURIComponent(hikers)}/connect`;
  const createForm = (props: { onConnected?: (g: GroupInfo) => void } = {}) =>
    render(<ApprovalsProvider><CreateGroupForm place="groups" {...props} /></ApprovalsProvider>);
  const create = async (name = 'Hikers') => {
    type(screen.getByLabelText('Group name') as HTMLInputElement, name);
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await settle();
  };
  const CREATED = 'Hikers was created';
  const NOT_READY = 'Hikers was created, but it isn’t ready yet.';

  it('shows the group waiting once it is created', async () => {
    fakeFetch({ 'POST /api/groups': { json: { group: hikers, url: 'https://pds.test/create' } } });
    createForm();
    screen.getByRole('button', { name: 'Create a group' }).focus();
    await create(' Hikers ');
    expect(posts()).toEqual([{ key: 'POST /api/groups', body: { name: 'Hikers', handle: 'hikers' } }]);
    expect(tabs.tabs.opened).toEqual(['/connecting']);
    expect(tabs.tabs.sent).toEqual(['https://pds.test/create']);
    expect(assign).not.toHaveBeenCalled();
    const title = screen.getByText(CREATED);
    expect(document.activeElement).toBe(title);
    expect(screen.getByText(WAITING).closest('[aria-live="polite"]')!.contains(title)).toBe(true);
    expect(screen.getByRole('button', { name: 'Open again' })).toBeTruthy();
    expect(screen.queryByLabelText('Group name')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    const name = screen.getByLabelText('Group name') as HTMLInputElement;
    expect(name.value).toBe('');
    expect((screen.getByLabelText(/^Handle/) as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(name);
    expect(createdGroup.list()).toEqual([]);
    expect(screen.queryByText(WAITING)).toBeNull();
  });

  it('lets go of the group on Back: its approval later shows nothing', async () => {
    fakeFetch({ 'POST /api/groups': { json: { group: hikers, url: 'https://pds.test/create' } } });
    const onConnected = vi.fn();
    createForm({ onConnected });
    await create();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    listed = [hikers];
    await tell({ group: hikers });
    await settle();
    expect(screen.queryByText(CREATED)).toBeNull();
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(screen.getByLabelText('Group name')).toBeTruthy();
    expect(onConnected).not.toHaveBeenCalled();
  });

  it('keeps what is typed from changing while it is created', async () => {
    fakeFetch({ 'POST /api/groups': new Promise<Answer>(() => {}) });
    createForm();
    await create();
    expect((screen.getByLabelText('Group name') as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByLabelText(/^Handle/) as HTMLInputElement).readOnly).toBe(true);
  });

  it('keeps the form when creating fails', async () => {
    fakeFetch({ 'POST /api/groups': { status: 400, json: { error: 'HandleTaken', message: 'taken' } } });
    createForm();
    await create();
    const told = screen.getByText('That handle is taken. Try another one.');
    expect(told.closest('[aria-live="polite"]')).toBeTruthy();
    expect((screen.getByLabelText('Group name') as HTMLInputElement).value).toBe('Hikers');
    expect((screen.getByLabelText(/^Handle/) as HTMLInputElement).value).toBe('hikers');
    expect((screen.getByRole('button', { name: 'Create a group' }) as HTMLButtonElement).disabled).toBe(false);
    expect(tabs.tabs.sent).toEqual([]);
    expect(createdGroup.list()).toEqual([]);
  });

  describe('the focus after a refused group', () => {
    /** Presses Create as a browser does: the focus is on the button, which loses it while busy (not in jsdom). */
    const refuse = async (error: string, then?: () => void) => {
      let answer!: (a: Answer) => void;
      fakeFetch({ 'POST /api/groups': new Promise<Answer>((r) => (answer = r)) });
      createForm();
      type(screen.getByLabelText('Group name') as HTMLInputElement, 'Hikers');
      const press = screen.getByRole('button', { name: 'Create a group' });
      press.focus();
      fireEvent.click(press);
      await settle();
      press.blur();
      then?.();
      answer({ status: 400, json: { error, message: 'no' } });
      await settle();
    };

    it.each(['HandleTaken', 'InvalidHandle'])('goes to the handle: %s', async (error) => {
      await refuse(error);
      expect(document.activeElement).toBe(screen.getByLabelText(/^Handle/));
    });

    it.each(['InvalidName', 'UpstreamFailure'])('goes to the name otherwise: %s', async (error) => {
      await refuse(error);
      expect(document.activeElement).toBe(screen.getByLabelText('Group name'));
    });

    it('stays where the person took it', async () => {
      const elsewhere = document.createElement('button');
      document.body.append(elsewhere);
      await refuse('HandleTaken', () => elsewhere.focus());
      expect(document.activeElement).toBe(elsewhere);
      elsewhere.remove();
    });
  });

  it('never creates it twice', async () => {
    fakeFetch({
      'POST /api/groups': { json: { group: hikers, url: 'https://pds.test/create' } },
      [hikersKey]: { json: { url: 'https://pds.test/authorize' } }
    });
    const { unmount } = createForm();
    await create();
    fireEvent.click(screen.getByRole('button', { name: 'Open again' }));
    await settle();
    await tell({ group: hikers, problem: 'GroupSignIn' });
    expect(screen.getByText('You didn’t finish signing in to the group’s host, so it isn’t connected.')).toBeTruthy();
    unmount();
    // A reload: a new store reads what the tab kept.
    createForm();
    await settle();
    expect(screen.getByText(CREATED)).toBeTruthy();
    expect(screen.getByText(NOT_READY)).toBeTruthy();
    expect(screen.queryByLabelText('Group name')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(posts()).toEqual([
      { key: 'POST /api/groups', body: { name: 'Hikers', handle: 'hikers' } },
      { key: hikersKey, body: { setup: true } },
      { key: hikersKey, body: { setup: true } }
    ]);
    expect(screen.getByText(WAITING)).toBeTruthy();
  });

  it('offers to finish a group whose sign-in could not start', async () => {
    fakeFetch({ 'POST /api/groups': { json: { group: hikers } }, [hikersKey]: { json: { url: 'https://pds.test/authorize' } } });
    createForm();
    await create();
    expect(tabs.tabs.sent).toEqual([]);
    expect(screen.getByText(NOT_READY).closest('[aria-live="polite"]')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create a group' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(posts().map((c) => c.key)).toEqual(['POST /api/groups', hikersKey]);
    expect(tabs.tabs.sent).toEqual(['https://pds.test/authorize']);
  });

  it('tells when the group it created can’t be connected', async () => {
    fakeFetch({ 'POST /api/groups': { json: { group: hikers } }, [hikersKey]: { status: 500, json: { error: 'InternalError' } } });
    createForm();
    await create();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(screen.getByText('Something went wrong. Try again.').closest('[aria-live="polite"]')).toBeTruthy();
  });

  it('never creates it twice without storage either', async () => {
    vi.stubGlobal('sessionStorage', undefined);
    fakeFetch({ 'POST /api/groups': { json: { group: hikers, url: 'https://pds.test/create' } } });
    const { unmount } = createForm();
    await create();
    unmount();
    createForm();
    expect(screen.getByText(CREATED)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create a group' })).toBeNull();
  });

  it('shows an empty form once the group it created is connected, and says so once', async () => {
    fakeFetch({ 'POST /api/groups': { json: { group: hikers, url: 'https://pds.test/create' } } });
    const onConnected = vi.fn();
    createForm({ onConnected });
    await create();
    screen.getByRole('button', { name: 'Open again' }).focus();
    listed = [hikers];
    await tell({ group: hikers });
    await settle();
    const name = screen.getByLabelText('Group name') as HTMLInputElement;
    expect(name.value).toBe('');
    expect(document.activeElement).toBe(name);
    expect(onConnected).toHaveBeenCalledTimes(1);
    expect(onConnected).toHaveBeenCalledWith(expect.objectContaining({ did: hikers }));
    expect(createdGroup.list()).toEqual([]);
  });

  it('shows an empty form once a group created before a reload turns out to be connected', async () => {
    createdGroup.set({ did: hikers, displayName: 'Hikers' }, 'groups');
    listed = [hikers];
    fakeFetch({});
    createForm();
    expect(screen.getByText(CREATED)).toBeTruthy();
    await settle();
    expect(screen.getByLabelText('Group name')).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
    expect(createdGroup.list()).toEqual([]);
  });

  it('checks the handle with a pattern browsers accept', () => {
    fakeFetch({});
    createForm();
    // Browsers compile it with the v flag, and ignore a pattern that doesn't.
    const pattern = new RegExp(`^(?:${(screen.getByLabelText(/^Handle/) as HTMLInputElement).pattern})$`, 'v');
    for (const ok of ['a', 'ski', 'ski-trip-2']) expect(pattern.test(ok)).toBe(true);
    for (const bad of ['-ski', 'ski-', 'Ski', 'ski.trip', 'ski\\trip']) expect(pattern.test(bad)).toBe(false);
  });

  it('starts a group from the tiles', async () => {
    fakeFetch({ 'POST /api/groups': { json: { group: hikers, url: 'https://pds.test/create' } } });
    tiles();
    fireEvent.click(screen.getByRole('button', { name: 'Start a new group' }));
    type(screen.getByLabelText('Group name') as HTMLInputElement, 'Hikers');
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await settle();
    expect(posts().map((c) => c.body)).toEqual([{ name: 'Hikers', handle: 'hikers' }]);
    expect(screen.getByText('Hikers was created')).toBeTruthy();
  });

  it('opens the start tile for a group created there but not finished', () => {
    createdGroup.set({ did: hikers, displayName: 'Hikers' }, 'groups');
    fakeFetch({});
    tiles();
    expect(screen.getByRole('button', { name: 'Start a new group' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Hikers was created')).toBeTruthy();
  });

  /** A group created in this tab whose setup isn't done. */
  const unready = () => createdGroup.set({ did: flatmates, displayName: 'Flatmates', unready: true }, 'groups');
  const lookUp = async (handle: string) => {
    const field = screen.getByLabelText('Its handle or a link to it') as HTMLInputElement;
    type(field, handle);
    await advance(400);
    await settle();
    return field;
  };

  it('retries a new group without creating it again', async () => {
    unready();
    fakeFetch({
      [lookupKey('flatmates.groups.example.com')]: found(flatmates, 'Flatmates'),
      [connectKey]: { json: { url: 'https://pds.test/authorize' } }
    });
    connectForm();
    await lookUp('flatmates.groups.example.com');
    const text = screen.getByText('Flatmates was created, but it isn’t ready yet.');
    expect(text.closest('[aria-live="polite"]')).toBeTruthy();
    // Its setup writes to the group.
    expect(screen.queryByText(/Nothing is added to the group/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    await settle();
    expect(posts()).toEqual([{ key: connectKey, body: { setup: true } }]);
    expect(screen.getByText(WAITING)).toBeTruthy();
  });

  it('sets up only the new group that was not ready', async () => {
    unready();
    const key = `POST /api/groups/${encodeURIComponent(hikers)}/connect`;
    fakeFetch({ [lookupKey('hikers.groups.example.com')]: found(hikers, 'Hikers'), [key]: { json: { url: 'https://pds.test/authorize' } } });
    connectForm();
    await lookUp('hikers.groups.example.com');
    expect(screen.getByText(/Nothing is added to the group/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await settle();
    expect(posts()).toEqual([{ key, body: {} }]);
  });

  const lookups = {
    [lookupKey('flatmates.groups.example.com')]: found(flatmates, 'Flatmates'),
    [`POST /api/groups/${encodeURIComponent(flatmates)}/connect`]: { json: { url: 'https://pds.test/authorize' } }
  };
  const tell = (outcome: { group: string; problem?: string }) => act(async () => tabs.tell(outcome));

  it('shows the same under the group it found', async () => {
    fakeFetch(lookups);
    connectForm({ offerOpen: true });
    await lookUp('flatmates.groups.example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await settle();
    const live = screen.getByText(WAITING).closest('[aria-live="polite"]')!;
    expect(within(live as HTMLElement).getByText('Flatmates')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open again Flatmates' })).toBeTruthy();

    await tell({ group: flatmates, problem: 'GroupSignIn' });
    expect(screen.getByText('You didn’t finish signing in to pds.test, so Flatmates isn’t connected.').closest('[aria-live="polite"]')).toBe(live);
    fireEvent.click(screen.getByRole('button', { name: 'Try again Flatmates' }));
    await settle();
    expect(screen.getByText(WAITING)).toBeTruthy();

    listed = [flatmates];
    await tell({ group: flatmates });
    await settle();
    expect(within(live as HTMLElement).getByText('Connected')).toBeTruthy();
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe(`/groups/${encodeURIComponent(flatmates)}`);
  });

  it('keeps the input, and tells onStarted when a connect starts', async () => {
    fakeFetch(lookups);
    const onStarted = vi.fn();
    connectForm({ onStarted });
    const field = await lookUp('flatmates.groups.example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(onStarted).toHaveBeenCalledWith(flatmates);
    await settle();
    field.focus();
    listed = [flatmates];
    await tell({ group: flatmates });
    await settle();
    expect(screen.getByText('Connected')).toBeTruthy();
    expect(screen.getByLabelText('Its handle or a link to it')).toBe(field);
    expect(field.value).toBe('flatmates.groups.example.com');
    expect(document.activeElement).toBe(field);
    // No way out of the welcome screen.
    expect(screen.queryByRole('link', { name: 'Open' })).toBeNull();
  });

  it('tells onStarted for Connect, Open again and Try again there, not for Cancel', async () => {
    fakeFetch(lookups);
    const onStarted = vi.fn();
    /** Connects the group from another place on the page. */
    function Elsewhere() {
      const { connect } = useApprovals();
      return <button type="button" onClick={() => connect(flatmates)}>Elsewhere</button>;
    }
    render(
      <ApprovalsProvider>
        <Elsewhere />
        <ConnectGroup groups={[]} onStarted={onStarted} />
      </ApprovalsProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Elsewhere' }));
    await settle();
    await lookUp('flatmates.groups.example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Flatmates' }));
    expect(onStarted).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Open again Flatmates' }));
    await settle();
    await tell({ group: flatmates, problem: 'GroupSignIn' });
    fireEvent.click(screen.getByRole('button', { name: 'Try again Flatmates' }));
    expect(onStarted.mock.calls).toEqual([[flatmates], [flatmates], [flatmates]]);
  });

  it('goes to what replaced Connect', async () => {
    fakeFetch(lookups);
    connectForm();
    await lookUp('flatmates.groups.example.com');
    const connect = screen.getByRole('button', { name: 'Connect' });
    connect.focus();
    fireEvent.click(connect);
    await settle();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open again Flatmates' }));
  });
});
