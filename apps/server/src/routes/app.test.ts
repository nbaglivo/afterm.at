import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signSession } from '../auth/cookie.ts';
import { createApp } from './app.ts';
import { openDatabase, SqliteLedger } from '../storage/ledger-db.ts';
import { SqliteWelcome } from '../storage/welcome.ts';
import { SqlitePendingSetup } from '../storage/pending-setup.ts';
import { CachedDirectory } from '../storage/cached.ts';
import { MigratingLedger } from '../storage/ledger.ts';
import { HistoryService } from '../history/service.ts';
import { SqliteConfirmations } from '../storage/confirmations.ts';
import { FakeAuth, MemoryHistory, MemoryPreferences, MemoryStorage, FakeFinder } from './fakes.test-util.ts';
import { StorageError } from '../storage/errors.ts';
import { SqliteGroupSearch } from '../storage/group-search.ts';
import type { Found } from '../groups/search.ts';
import { captureLogs } from '../telemetry/testing.test-util.ts';

const secret = 'x'.repeat(32);
const group = 'did:plc:group0000000000000000000';
const alice = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const bob = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const carol = 'did:plc:cccccccccccccccccccccccc';
const mallory = 'did:plc:mmmmmmmmmmmmmmmmmmmmmmmm';

let auth: FakeAuth;
let storage: MemoryStorage;
let finder: FakeFinder;
let preferences: MemoryPreferences;
let history: MemoryHistory;
let confirmations: SqliteConfirmations;
let pendingSetup: SqlitePendingSetup;
let app: ReturnType<typeof createApp>;

const as = (user: string | null) => {
  const headers = (extra: Record<string, string> = {}) => ({
    ...(user ? { cookie: `afterm_session=${signSession(user, secret)}` } : {}),
    ...extra
  });
  const json = (method: string) => (path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: headers({ 'content-type': 'application/json' }),
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
  return {
    get: (path: string) => app.request(path, { headers: headers() }),
    post: json('POST'),
    put: json('PUT'),
    del: json('DELETE')
  };
};

beforeEach(() => {
  auth = new FakeAuth();
  storage = new MemoryStorage();
  finder = new FakeFinder();
  preferences = new MemoryPreferences();
  history = new MemoryHistory();
  const db = openDatabase(':memory:');
  confirmations = new SqliteConfirmations(db);
  pendingSetup = new SqlitePendingSetup(db);
  app = createApp({
    auth,
    finder,
    welcome: new SqliteWelcome(openDatabase(':memory:')),
    pendingSetup,
    storage,
    ledger: new MigratingLedger(new SqliteLedger(db), storage),
    history: new HistoryService(confirmations, history),
    preferences,
    config: { cookieSecret: secret, webUrl: 'http://web.test', publicUrl: 'http://api.test' },
    avatars: async (dids) => Object.fromEntries(dids.filter((d) => d === alice).map((d) => [d, 'https://cdn.test/alice.jpg'])),
    displayNames: async (dids) => Object.fromEntries(dids.filter((d) => d === alice).map((d) => [d, 'Alice']))
  });
  for (const [did, handle] of [
    [alice, 'alice.test'],
    [bob, 'bob.test'],
    [carol, 'carol.test'],
    [mallory, 'mallory.test']
  ] as const)
    auth.handles.set(did, handle);
  storage.addMember(group, alice, ['admin', 'member']);
  storage.addMember(group, bob, ['member']);
  storage.addMember(group, carol, ['member']);
  for (const u of [alice, bob, carol]) auth.connect(u, group);
});

const taxi = { title: 'Taxi', amount: 900, currency: 'EUR', split: { $type: 'at.afterm.expense#equal', participants: [alice, bob, carol] } };

describe('sessions', () => {
  it('needs a signed-in user', async () => {
    expect((await as(null).get('/api/me')).status).toBe(401);
    expect((await as(null).get(`/api/groups/${group}`)).status).toBe(401);
  });

  it('starts login at the user PDS and sets the cookie on callback', async () => {
    const res = await as(null).post('/api/login', { handle: 'alice.test' });
    expect(await res.json()).toEqual({ url: 'https://pds.test/authorize?login_hint=alice.test' });
    const nonce = /afterm_login=([^;]+)/.exec(res.headers.get('set-cookie') ?? '')?.[1];
    expect(nonce).toBeTruthy();
    auth.nextLogin = alice;
    const cb = await app.request('/oauth/callback?code=x&state=y', { headers: { cookie: `afterm_login=${nonce}` } });
    expect(cb.status).toBe(302);
    expect(cb.headers.get('location')).toBe('http://web.test/');
    expect(cb.headers.get('set-cookie')).toMatch(/afterm_session=.*HttpOnly/);
  });

  const loginReturning = async (returnTo: string) => {
    const res = await as(null).post('/api/login', { handle: 'alice.test', returnTo });
    const cookies = res.headers.get('set-cookie') ?? '';
    const nonce = /afterm_login=([^;]+)/.exec(cookies)?.[1];
    const ret = /afterm_return=([^;]+)/.exec(cookies)?.[1];
    return { nonce, ret, cookies };
  };

  it('login returns to the approval page', async () => {
    const { nonce, ret, cookies } = await loginReturning('/authorize?request=abc');
    expect(cookies).toMatch(/afterm_return=[^;]+; Max-Age=600; Path=\/oauth; HttpOnly; SameSite=Lax/i);
    auth.nextLogin = alice;
    const cb = await app.request('/oauth/callback?code=x&state=y', {
      headers: { cookie: `afterm_login=${nonce}; afterm_return=${ret}` }
    });
    expect(cb.headers.get('location')).toBe('http://web.test/authorize?request=abc');
    expect(cb.headers.get('set-cookie')).toMatch(/afterm_return=;/);
  });

  it('ignores other returnTo values', async () => {
    for (const bad of ['https://evil.test', '//evil.test', '/settings', '/authorize?request=a&x=1']) {
      const { nonce, ret } = await loginReturning(bad);
      expect(ret).toBeUndefined();
      auth.nextLogin = alice;
      const cb = await app.request('/oauth/callback?code=x&state=y', { headers: { cookie: `afterm_login=${nonce}` } });
      expect(cb.headers.get('location')).toBe('http://web.test/');
    }
  });

  it('a failed login still goes to /?error=login', async () => {
    const { ret } = await loginReturning('/authorize?request=abc');
    const cb = await app.request('/oauth/callback?code=x&state=y', {
      headers: { cookie: `afterm_login=other; afterm_return=${ret}` }
    });
    expect(cb.headers.get('location')).toBe('http://web.test/?error=login');
    expect(cb.headers.get('set-cookie')).toMatch(/afterm_return=;/);
  });

  it('starts sign-up at the chosen provider and finishes like a login', async () => {
    const res = await as(null).post('/api/signup', { provider: 'https://eurosky.test' });
    expect(await res.json()).toEqual({ url: 'https://eurosky.test/authorize?prompt=create' });
    const nonce = /afterm_login=([^;]+)/.exec(res.headers.get('set-cookie') ?? '')?.[1];
    expect(nonce).toBeTruthy();
    auth.nextLogin = alice;
    const cb = await app.request('/oauth/callback?code=x&state=y', { headers: { cookie: `afterm_login=${nonce}` } });
    expect(cb.headers.get('location')).toBe('http://web.test/');
  });

  it('says when a provider takes no sign-ups from apps', async () => {
    const res = await as(null).post('/api/signup', { provider: 'https://nosignup.test' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('SignupUnsupported');
    const bad = await as(null).post('/api/signup', { provider: '' });
    expect((await bad.json()).error).toBe('InvalidProvider');
  });

  it('refuses a login callback started in another browser', async () => {
    auth.nextLogin = alice;
    const cb = await app.request('/oauth/callback?code=x&state=y');
    expect(cb.headers.get('location')).toBe('http://web.test/?error=login');
    expect(cb.headers.get('set-cookie') ?? '').not.toMatch(/afterm_session=[^;]+\./);
  });

  it('refuses mutations that are not JSON', async () => {
    const res = await app.request('/api/logout', {
      method: 'POST',
      headers: { cookie: `afterm_session=${signSession(alice, secret)}` }
    });
    expect(res.status).toBe(415);
  });

  it('answers who is signed in', async () => {
    expect(await (await as(alice).get('/api/me')).json()).toEqual({
      did: alice,
      handle: 'alice.test',
      displayName: 'Alice',
      language: null,
      avatar: 'https://cdn.test/alice.jpg'
    });
  });
});

describe('preferences', () => {
  it('answers the saved language with who is signed in', async () => {
    preferences.languages.set(alice, 'es');
    expect(await (await as(alice).get('/api/me')).json()).toMatchObject({ did: alice, language: 'es' });
  });

  it('answers no language when it cannot be read', async () => {
    preferences.refuse = 'UpstreamFailure';
    expect(await (await as(alice).get('/api/me')).json()).toMatchObject({ did: alice, language: null });
  });

  it('answers without a language when the PDS is too slow to read it', async () => {
    const db = openDatabase(':memory:');
    app = createApp({
      auth,
      finder: new FakeFinder(),
      welcome: new SqliteWelcome(openDatabase(':memory:')),
      pendingSetup: new SqlitePendingSetup(openDatabase(':memory:')),
      storage,
      ledger: new MigratingLedger(new SqliteLedger(db), storage),
      history: new HistoryService(new SqliteConfirmations(db), history),
      preferences: { getLanguage: () => new Promise(() => {}), setLanguage: async () => {} },
      config: { cookieSecret: secret, webUrl: 'http://web.test', publicUrl: 'http://api.test' },
      preferencesTimeoutMs: 20
    });
    expect(await (await as(alice).get('/api/me')).json()).toMatchObject({ did: alice, language: null });
  });

  it('saves the language in the person own repo', async () => {
    const res = await as(alice).put('/api/preferences', { language: 'es' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ language: 'es' });
    expect(preferences.languages.get(alice)).toBe('es');
  });

  it('refuses a language it does not know', async () => {
    const res = await as(alice).put('/api/preferences', { language: 'fr' });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'InvalidLanguage' });
    expect(preferences.languages.has(alice)).toBe(false);
  });

  it('needs a signed-in user', async () => {
    expect((await as(null).put('/api/preferences', { language: 'es' })).status).toBe(401);
  });

  it('passes on the PDS refusing the write, as for a session without the scope', async () => {
    preferences.refuse = 'ScopeMissingError';
    const res = await as(alice).put('/api/preferences', { language: 'es' });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: 'ScopeMissingError' });
  });
});

describe('groups', () => {
  it('creates the group through the person, then signs in as it and sets it up on callback', async () => {
    const res = await as(alice).post('/api/groups', { name: 'Ski trip', handle: 'ski-trip' });
    expect(res.status).toBe(200);
    const created = storage.created.at(-1)!;
    expect(created).toEqual({ user: alice, name: 'Ski trip', label: 'ski-trip', did: created.did });
    expect((await res.json()).url).toBe(`https://host.test/authorize?created=${created.did}&user=${alice}`);
    expect(pendingSetup.has(created.did)).toBe(true);
    auth.nextGroup = { group: created.did, created: true };
    const cb = await app.request('/oauth/group-callback?code=x&state=y', {
      headers: { cookie: `afterm_session=${signSession(alice, secret)}` }
    });
    expect(cb.status).toBe(302);
    expect(storage.setUp).toEqual([created.did]);
    expect(pendingSetup.has(created.did)).toBe(false);
  });

  it('refuses a group without a name or with a handle that is not one plain label', async () => {
    for (const body of [
      { name: '', handle: 'ski' },
      { name: 'Ski', handle: '' },
      { name: 'Ski', handle: 'Ski' },
      { name: 'Ski', handle: 'ski.trip' },
      { name: 'Ski', handle: '-ski' },
      { name: 'x'.repeat(65), handle: 'ski' }
    ]) {
      const res = await as(alice).post('/api/groups', body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(storage.created).toEqual([]);
  });

  it('passes on the host refusing a group', async () => {
    storage.refuseCreate = 'HandleTaken';
    const res = await as(alice).post('/api/groups', { name: 'Ski', handle: 'ski' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('HandleTaken');
  });

  it('answers a group it created even when its sign-in cannot start, and reports why', async () => {
    const logs = captureLogs();
    auth.createdGroupUrl = async () => {
      throw new Error('host down');
    };
    const res = await as(alice).post('/api/groups', { name: 'Ski trip', handle: 'ski-trip' });
    expect(logs.entries()).toContainEqual(expect.objectContaining({ event: 'group.sign-in', user: alice }));
    logs.restore();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ group: storage.created.at(-1)!.did });
    expect(storage.created).toHaveLength(1);
  });

  it('links to the host console for a group on the host, when one is configured', async () => {
    expect((await (await as(alice).get(`/api/groups/${group}`)).json()).manageUrl).toBeUndefined();
    app = createApp({
      auth,
      finder: new FakeFinder(),
      welcome: new SqliteWelcome(openDatabase(':memory:')),
      pendingSetup: new SqlitePendingSetup(openDatabase(':memory:')),
      storage,
      ledger: new MigratingLedger(new SqliteLedger(openDatabase(':memory:')), storage),
      history: new HistoryService(confirmations, history),
      preferences,
      config: { cookieSecret: secret, webUrl: 'http://web.test', publicUrl: 'http://api.test', groupConsoleUrl: 'https://console.test/' }
    });
    expect((await (await as(alice).get(`/api/groups/${group}`)).json()).manageUrl).toBe('https://console.test/g/trip.groups.test/settings');
    storage.groupInfo = async (s) => ({ did: s.group, handle: 'trip.elsewhere.test' });
    expect((await (await as(alice).get(`/api/groups/${group}`)).json()).manageUrl).toBeUndefined();
  });

  it('answers the handle domain new groups get', async () => {
    expect(await (await as(alice).get('/api/host')).json()).toEqual({ handleDomain: '.groups.test' });
  });

  describe('returning from a group sign-in', () => {
    const dave = 'did:plc:dddddddddddddddddddddddd';
    const did = encodeURIComponent(group);
    const callback = async (user: string) =>
      (
        await app.request('/oauth/group-callback?code=x&state=y', {
          headers: { cookie: `afterm_session=${signSession(user, secret)}` }
        })
      ).headers.get('location');
    const base = 'http://web.test/connected?';
    const down = async () => {
      throw new StorageError(502, 'UpstreamFailure', 'down');
    };

    it('asks for a sign-in without a place, whatever the client sends', async () => {
      const connect = await as(alice).post(`/api/groups/${group}/connect`, { from: 'groups' });
      expect((await connect.json()).url).toBe(`https://host.test/authorize?group=${group}&user=${alice}`);
      const retry = await as(alice).post(`/api/groups/${group}/connect`, { from: 'groups', setup: true });
      expect((await retry.json()).url).toBe(`https://host.test/authorize?group=${group}&user=${alice}&setup=true`);
      const create = await as(alice).post('/api/groups', { name: 'Ski', handle: 'ski', from: 'groups' });
      expect((await create.json()).url).toBe(`https://host.test/authorize?created=${storage.created.at(-1)!.did}&user=${alice}`);
    });

    it('sends a member back, connected', async () => {
      auth.nextGroup = { group, created: false };
      expect(await callback(bob)).toBe(`${base}connected=${did}`);
      expect(await auth.groupsOf(bob)).toContain(group);
    });

    it('sets up a new group and says it is connected', async () => {
      auth.nextGroup = { group, created: true };
      expect(await callback(alice)).toBe(`${base}connected=${did}`);
      expect(storage.setUp).toEqual([group]);
    });

    describe('connecting writes nothing without setup', () => {
      it('for an admin, from the group page', async () => {
        auth.nextGroup = { group, created: false };
        expect(await callback(alice)).toBe(`${base}connected=${did}`);
        expect(storage.setUp).toEqual([]);
      });

      it('for an admin, after an accepted invite', async () => {
        storage.addMember(group, dave, ['admin']);
        await as(dave).post(`/api/invites/${group}/accept`, {});
        auth.nextGroup = { group, created: false };
        expect(await callback(dave)).toBe(`${base}connected=${did}`);
        expect(storage.setUp).toEqual([]);
      });
    });

    it('sets up a retried group for its admin only', async () => {
      auth.nextGroup = { group, created: false, setup: true };
      expect(await callback(bob)).toBe(`${base}connected=${did}`);
      expect(storage.setUp).toEqual([]);
      expect(await callback(alice)).toBe(`${base}connected=${did}`);
      expect(storage.setUp).toEqual([group]);
    });

    describe('a group created through Afterm and not set up yet', () => {
      beforeEach(() => pendingSetup.mark(group));

      it('is set up by its admin connecting without setup, and is then forgotten', async () => {
        auth.nextGroup = { group, created: false };
        expect(await callback(alice)).toBe(`${base}connected=${did}`);
        expect(storage.setUp).toEqual([group]);
        expect(pendingSetup.has(group)).toBe(false);
        expect(await callback(alice)).toBe(`${base}connected=${did}`);
        expect(storage.setUp).toEqual([group]);
      });

      it('is not set up by a member who is not an admin, and stays marked', async () => {
        auth.nextGroup = { group, created: false };
        expect(await callback(bob)).toBe(`${base}connected=${did}`);
        expect(storage.setUp).toEqual([]);
        expect(pendingSetup.has(group)).toBe(true);
      });

      it('says it still needs its setup when that fails, keeps the session and stays marked', async () => {
        auth.nextGroup = { group, created: false };
        storage.setupGroup = down;
        expect(await callback(alice)).toBe(`${base}error=groupNotReady&group=${did}`);
        expect(await auth.groupsOf(alice)).toContain(group);
        expect(pendingSetup.has(group)).toBe(true);
      });

      it('says it still needs its setup when its session is not restored, and stays marked', async () => {
        auth.nextGroup = { group, created: false };
        auth.groupAgent = async () => null;
        expect(await callback(alice)).toBe(`${base}error=groupNotReady&group=${did}`);
        expect(await auth.groupsOf(alice)).toContain(group);
        expect(pendingSetup.has(group)).toBe(true);
      });

      it('drops the session of someone who is not a member', async () => {
        auth.nextGroup = { group, created: false };
        expect(await callback(dave)).toBe(`${base}error=notMember&group=${did}`);
        expect(await auth.groupsOf(dave)).not.toContain(group);
        expect(storage.setUp).toEqual([]);
        expect(pendingSetup.has(group)).toBe(true);
      });

      it('is forgotten after a retry with setup', async () => {
        auth.nextGroup = { group, created: false, setup: true };
        expect(await callback(alice)).toBe(`${base}connected=${did}`);
        expect(pendingSetup.has(group)).toBe(false);
      });
    });

    it.each([undefined, true] as const)('drops the session of someone who is not a member (setup: %s)', async (setup) => {
      auth.nextGroup = { group, created: false, ...(setup ? { setup } : {}) };
      expect(await callback(dave)).toBe(`${base}error=notMember&group=${did}`);
      expect(await auth.groupsOf(dave)).not.toContain(group);
      expect(storage.setUp).toEqual([]);
    });

    it('drops the group session when the membership check fails', async () => {
      auth.nextGroup = { group, created: false };
      storage.membership = down;
      expect(await callback(bob)).toBe(`${base}error=group&group=${did}`);
      expect(await auth.groupsOf(bob)).not.toContain(group);
    });

    it('drops the session of a connect whose session is not restored', async () => {
      auth.nextGroup = { group, created: false };
      auth.groupAgent = async () => null;
      expect(await callback(bob)).toBe(`${base}error=notMember&group=${did}`);
      expect(await auth.groupsOf(bob)).not.toContain(group);
    });

    it.each([
      ['its session is not restored', () => (auth.groupAgent = async () => null)],
      ['the membership check fails', () => (storage.membership = down)]
    ])('keeps the session of a retried new group when %s', async (_, fail) => {
      auth.nextGroup = { group, created: false, setup: true };
      fail();
      expect(await callback(alice)).toBe(`${base}error=groupNotReady&group=${did}`);
      expect(await auth.groupsOf(alice)).toContain(group);
      expect(storage.setUp).toEqual([]);
    });

    it('says a new group still needs its setup when its session is not restored, and keeps it', async () => {
      auth.nextGroup = { group, created: true };
      auth.groupAgent = async () => null;
      expect(await callback(alice)).toBe(`${base}error=groupNotReady&group=${did}`);
      expect(storage.setUp).toEqual([]);
      expect(await auth.groupsOf(alice)).toContain(group);
    });

    it('still answers when dropping the group session after a failed check fails too', async () => {
      auth.nextGroup = { group, created: false };
      storage.membership = down;
      auth.dropGroup = async () => {
        throw new Error('store down');
      };
      expect(await callback(bob)).toBe(`${base}error=group&group=${did}`);
    });

    it.each([{ created: true }, { created: false, setup: true as const }])(
      'says the group still needs its setup when that fails, and keeps the session: %o',
      async (how) => {
        auth.nextGroup = { group, ...how };
        storage.setupGroup = down;
        expect(await callback(alice)).toBe(`${base}error=groupNotReady&group=${did}`);
        expect(await auth.groupsOf(alice)).toContain(group);
      }
    );

    it('reports a connect that was not finished', async () => {
      auth.finishError = new Error('denied');
      auth.failedState = { kind: 'connect', user: bob, group };
      expect(await callback(bob)).toBe(`${base}error=groupSignIn&group=${did}`);
    });

    it('says a new group was not approved, also when its retry is not', async () => {
      auth.finishError = new Error('denied');
      auth.failedState = { kind: 'create', user: bob, group };
      expect(await callback(bob)).toBe(`${base}error=groupNotReady&group=${did}`);
      auth.failedState = { kind: 'connect', user: bob, group, setup: true };
      expect(await callback(bob)).toBe(`${base}error=groupNotReady&group=${did}`);
    });

    it('answers for the group that was asked for when the host signed in to another, and writes nothing', async () => {
      auth.nextGroup = { group: 'did:plc:other', created: false };
      auth.finishError = new Error('The host signed in to another group');
      auth.failedState = { kind: 'connect', user: alice, group };
      expect(await callback(alice)).toBe(`${base}error=groupSignIn&group=${did}`);
      expect(storage.setUp).toEqual([]);
    });

    it("does not use another user's failed state", async () => {
      auth.finishError = new Error('denied');
      auth.failedState = { kind: 'connect', user: alice, group };
      expect(await callback(bob)).toBe(`${base}error=group`);
      auth.failedState = null;
      expect(await callback(bob)).toBe(`${base}error=group`);
    });

    it('sends someone who is signed out to the login error', async () => {
      await as(bob).post('/api/logout');
      expect(await callback(bob)).toBe('http://web.test/?error=login');
    });
  });

  it('lists the groups the user is in, marking those with a group session', async () => {
    const body = await (await as(bob).get('/api/groups')).json();
    expect(body.groups).toEqual([{ did: group, handle: 'trip.groups.test', displayName: 'Trip', connected: true }]);
  });

  it('asks about all groups at once, keeping their order and one that fails', async () => {
    const [second, third] = ['did:plc:second', 'did:plc:third'];
    for (const g of [second, third]) {
      storage.addMember(g, bob, ['member']);
      auth.connect(bob, g);
    }
    const asked: string[] = [];
    let allAsked!: () => void;
    const all = new Promise<void>((r) => (allAsked = r));
    storage.groupInfo = async (s) => {
      asked.push(s.group);
      if (asked.length === 3) allAsked();
      await Promise.race([all, new Promise((_, no) => setTimeout(no, 500, new Error('asked in turn')))]);
      if (s.group === second) throw new StorageError(502, 'UpstreamFailure', 'down');
      return { did: s.group, displayName: s.group };
    };
    const body = await (await as(bob).get('/api/groups')).json();
    expect(body.groups).toEqual([
      { did: group, displayName: group, connected: true },
      { did: second, handle: 'trip.groups.test', connected: true },
      { did: third, displayName: third, connected: true }
    ]);
  });

  it('turns the old cookie away after signing out, and keeps the group connected for the next sign-in', async () => {
    await as(bob).post('/api/logout');
    expect((await as(bob).get('/api/groups')).status).toBe(401);
    expect((await as(bob).get(`/api/groups/${group}`)).status).toBe(401);
    expect((await as(bob).get('/oauth/group-callback?code=x')).headers.get('location')).toBe('http://web.test/?error=login');
    auth.signIn(bob);
    const body = await (await as(bob).get('/api/groups')).json();
    expect(body.groups).toEqual([{ did: group, handle: 'trip.groups.test', displayName: 'Trip', connected: true }]);
  });
});

describe('invites', () => {
  it('lets an admin invite by handle', async () => {
    const res = await as(alice).post(`/api/groups/${group}/invites`, { handle: 'mallory.test', message: 'hi' });
    expect(res.status).toBe(201);
    expect(storage.invites.get(mallory)).toEqual([{ group, message: 'hi' }]);
  });

  it('refuses a non-admin', async () => {
    const res = await as(bob).post(`/api/groups/${group}/invites`, { handle: 'mallory.test' });
    expect(res.status).toBe(403);
    expect(storage.invites.get(mallory)).toBeUndefined();
  });

  it('makes an invitee a member only after they accept', async () => {
    await as(alice).post(`/api/groups/${group}/invites`, { handle: 'mallory.test' });
    expect(await storage.membership({ agent: null as any, group, user: mallory })).toBeNull();
    const pending = await (await as(mallory).get('/api/invites')).json();
    expect(pending.invites).toHaveLength(1);
    const res = await as(mallory).post(`/api/invites/${group}/accept`);
    expect(res.status).toBe(200);
    expect((await res.json()).url).toContain(`group=${group}`);
    expect((await storage.membership({ agent: null as any, group, user: mallory }))?.roles).toEqual(['member']);
  });

  it('lets a new member in right after accepting, with a non-member lookup cached', async () => {
    const cached = new CachedDirectory(storage);
    const db = openDatabase(':memory:');
    app = createApp({
      auth,
      finder: new FakeFinder(),
      welcome: new SqliteWelcome(openDatabase(':memory:')),
      pendingSetup: new SqlitePendingSetup(openDatabase(':memory:')),
      storage: cached,
      ledger: new MigratingLedger(new SqliteLedger(db), cached),
      history: new HistoryService(new SqliteConfirmations(db), history),
      preferences,
      config: { cookieSecret: secret, webUrl: 'http://web.test', publicUrl: 'http://api.test' }
    });
    auth.connect(mallory, group);
    expect((await as(mallory).get(`/api/groups/${group}`)).status).toBe(403);
    await as(alice).post(`/api/groups/${group}/invites`, { handle: 'mallory.test' });
    expect((await as(mallory).post(`/api/invites/${group}/accept`)).status).toBe(200);
    expect((await as(mallory).get(`/api/groups/${group}`)).status).toBe(200);
  });
});

describe('group lookup', () => {
  const found = { did: group, handle: 'flat.groups.test', host: 'groups.test', isGroup: true };
  const lookup = (q: string) => as(bob).get(`/api/group-lookup?q=${encodeURIComponent(q)}`);

  it('looks a group up and says whether it is connected', async () => {
    finder.groups.set('flat.groups.test', found);
    expect(await (await lookup('flat.groups.test')).json()).toEqual({ ...found, connected: true });
    auth.groupSessions.get(bob)!.delete(group);
    expect((await (await lookup('flat.groups.test')).json()).connected).toBe(false);
  });

  it('answers GroupNotFound when nothing resolves', async () => {
    const res = await lookup('nobody.example.com');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'GroupNotFound' });
  });

  it('answers UpstreamFailure when the host fails', async () => {
    finder.lookup = async () => {
      throw new StorageError(502, 'UpstreamFailure', 'The group host failed');
    };
    const res = await lookup('flat.groups.test');
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe('UpstreamFailure');
  });

  it('needs a signed-in user', async () => {
    expect((await as(null).get('/api/group-lookup?q=x')).status).toBe(401);
  });
});

describe('leaving', () => {
  it('leaves through the group host', async () => {
    finder.hostDid = 'did:web:other.test';
    await as(carol).post(`/api/leave/${group}`);
    expect(storage.leftThrough).toEqual(['did:web:other.test']);
  });

  it('drops the group from Afterm', async () => {
    await as(carol).post(`/api/leave/${group}`);
    expect(await auth.groupsOf(carol)).not.toContain(group);
    const listed = (await (await as(carol).get('/api/groups')).json()).groups;
    expect(listed.map((g: { did: string }) => g.did)).not.toContain(group);
  });

  it('leaves through the configured host when the group host is not found', async () => {
    finder.hostError = new StorageError(502, 'UpstreamFailure', 'no');
    expect((await as(carol).post(`/api/leave/${group}`)).status).toBe(200);
    expect(storage.leftThrough).toEqual([undefined]);
  });
});

describe('access', () => {
  it('refuses a caller without a group session', async () => {
    const res = await as(mallory).get(`/api/groups/${group}`);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('NotConnected');
  });

  it('refuses a caller whose session has no membership behind it', async () => {
    auth.connect(mallory, group);
    const res = await as(mallory).get(`/api/groups/${group}`);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('NotAMember');
    expect((await as(mallory).post(`/api/groups/${group}/expenses`, taxi)).status).toBe(403);
  });
});

describe('ledger', () => {
  it('adds an expense paid by the caller by default, createdBy from the session', async () => {
    const res = await as(bob).post(`/api/groups/${group}/expenses`, { ...taxi, createdBy: alice });
    expect(res.status).toBe(201);
    const view = await (await as(bob).get(`/api/groups/${group}`)).json();
    expect(view.items[0].current).toMatchObject({ paidBy: bob, createdBy: bob });
    expect(storage.ledgers.get(group)).toBeUndefined();
  });

  it('shows entries seeded in the old space, keeping their original author in the history', async () => {
    storage.ledgers.set(group, [
      {
        uri: `at://did:plc:space/${group}/at.afterm.expense/aaa`,
        cid: 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku',
        record: {
          $type: 'at.afterm.expense',
          title: 'Hotel',
          amount: 3000,
          currency: 'EUR',
          paidBy: carol,
          split: { $type: 'at.afterm.expense#equal', participants: [alice, bob, carol] },
          createdBy: carol,
          createdAt: '2026-12-01T10:00:00.000Z'
        } as any
      }
    ]);
    const view = await (await as(bob).get(`/api/groups/${group}`)).json();
    expect(view.items).toHaveLength(1);
    expect(view.items[0].current.title).toBe('Hotel');
    expect(view.items[0].history[0].createdBy).toBe(carol);
  });

  it('never reads the old space for a group created through the callback', async () => {
    let reads = 0;
    const listLedger = storage.listLedger.bind(storage);
    storage.listLedger = async (s) => (reads++, listLedger(s));
    const res = await as(alice).post('/api/groups', { name: 'Ski trip', handle: 'ski-trip' });
    const created = storage.created.at(-1)!;
    auth.nextGroup = { group: created.did, created: true };
    await app.request('/oauth/group-callback?code=x&state=y', {
      headers: { cookie: `afterm_session=${signSession(alice, secret)}` }
    });
    expect(res.status).toBe(200);
    expect((await as(alice).get(`/api/groups/${created.did}`)).status).toBe(200);
    expect(reads).toBe(0);
  });

  it('never reads the old space for a group whose creator skipped the callback', async () => {
    let reads = 0;
    const listLedger = storage.listLedger.bind(storage);
    storage.listLedger = async (s) => (reads++, listLedger(s));
    await as(alice).post('/api/groups', { name: 'Ski trip', handle: 'ski-trip' });
    const created = storage.created.at(-1)!;
    auth.connect(alice, created.did);
    expect((await as(alice).get(`/api/groups/${created.did}`)).status).toBe(200);
    expect(reads).toBe(0);
  });

  it('edits a carried-over expense that has a real old-space uri', async () => {
    const uri = `at:space/${group}/at.afterm.ledger/self/${group}/at.afterm.expense/3mabcdefghijk`;
    storage.ledgers.set(group, [
      {
        uri,
        cid: 'bafyreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku',
        record: {
          $type: 'at.afterm.expense',
          title: 'Hotel',
          amount: 3000,
          currency: 'EUR',
          paidBy: carol,
          split: { $type: 'at.afterm.expense#equal', participants: [alice, bob, carol] },
          createdBy: carol,
          createdAt: '2026-12-01T10:00:00.000Z'
        } as any
      }
    ]);
    const edit = await as(bob).put(`/api/groups/${group}/items`, {
      uri,
      title: 'Hotel',
      amount: 1500,
      currency: 'EUR',
      paidBy: carol,
      split: { $type: 'at.afterm.expense#equal', participants: [alice, bob, carol] }
    });
    expect(edit.status).toBe(201);
    const view = await (await as(alice).get(`/api/groups/${group}`)).json();
    expect(view.items).toHaveLength(1);
    expect(view.items[0].current.amount).toBe(1500);
    expect(view.balances.EUR).toEqual({ [alice]: -500, [bob]: -500, [carol]: 1000 });
  });

  it('rejects an invalid split with field errors', async () => {
    const res = await as(bob).post(`/api/groups/${group}/expenses`, {
      ...taxi,
      split: { $type: 'at.afterm.expense#percent', shares: [{ member: alice, basisPoints: 5000 }] }
    });
    expect(res.status).toBe(400);
    expect((await res.json()).errors).toContainEqual(expect.objectContaining({ field: 'split' }));
  });

  it('rejects a participant who is not a member', async () => {
    const res = await as(bob).post(`/api/groups/${group}/expenses`, {
      ...taxi,
      split: { $type: 'at.afterm.expense#equal', participants: [bob, mallory] }
    });
    expect(res.status).toBe(400);
  });

  it('records a payment between two other members', async () => {
    const res = await as(alice).post(`/api/groups/${group}/payments`, { from: bob, to: carol, amount: 100, currency: 'EUR' });
    expect(res.status).toBe(201);
    const view = await (await as(alice).get(`/api/groups/${group}`)).json();
    expect(view.items[0].current).toMatchObject({ from: bob, to: carol, createdBy: alice });
  });

  it('lets one member edit and delete another member expense, with history', async () => {
    const { uri } = await (await as(alice).post(`/api/groups/${group}/expenses`, taxi)).json();
    const edit = await as(bob).put(`/api/groups/${group}/items`, { uri, ...taxi, amount: 600 });
    expect(edit.status).toBe(201);
    let view = await (await as(carol).get(`/api/groups/${group}`)).json();
    expect(view.items[0].current.amount).toBe(600);
    expect(view.balances.EUR).toEqual({ [alice]: 400, [bob]: -200, [carol]: -200 });

    const del = await as(bob).del(`/api/groups/${group}/items`, { uri });
    expect(del.status).toBe(201);
    view = await (await as(carol).get(`/api/groups/${group}`)).json();
    expect(view.items[0].deleted).toBe(true);
    expect(view.balances).toEqual({});

    const history = await (await as(carol).get(`/api/groups/${group}/history?uri=${encodeURIComponent(uri)}`)).json();
    expect(history.item.history.map((h: any) => [h.action, h.createdBy])).toEqual([
      ['create', alice],
      ['update', bob],
      ['delete', bob]
    ]);
  });

  it('writes no revision when an edit changes nothing', async () => {
    const { uri } = await (await as(alice).post(`/api/groups/${group}/expenses`, taxi)).json();
    const expense = await as(bob).put(`/api/groups/${group}/items`, { uri, ...taxi });
    expect(expense.status).toBe(200);
    const { uri: paymentUri } = await (await as(bob).post(`/api/groups/${group}/payments`, { to: alice, amount: 100, currency: 'EUR' })).json();
    const payment = await as(carol).put(`/api/groups/${group}/items`, { uri: paymentUri, to: alice, amount: 100, currency: 'EUR' });
    expect(payment.status).toBe(200);
    for (const u of [uri, paymentUri]) {
      const history = await (await as(alice).get(`/api/groups/${group}/history?uri=${encodeURIComponent(u)}`)).json();
      expect(history.item.history.map((h: any) => h.action)).toEqual(['create']);
    }
  });

  it('keeps the payer of a payment edited by someone else', async () => {
    const { uri } = await (await as(bob).post(`/api/groups/${group}/payments`, { to: alice, amount: 100, currency: 'EUR' })).json();
    await as(carol).put(`/api/groups/${group}/items`, { uri, to: alice, amount: 150, currency: 'EUR' });
    const view = await (await as(alice).get(`/api/groups/${group}`)).json();
    expect(view.items[0].current).toMatchObject({ from: bob, to: alice, amount: 150, createdBy: carol });
  });

  it('refuses to edit a deleted or unknown item', async () => {
    const { uri } = await (await as(alice).post(`/api/groups/${group}/expenses`, taxi)).json();
    await as(bob).del(`/api/groups/${group}/items`, { uri });
    expect((await as(bob).put(`/api/groups/${group}/items`, { uri, ...taxi })).status).toBe(409);
    expect((await as(bob).del(`/api/groups/${group}/items`, { uri: 'at:space/nope' })).status).toBe(404);
  });

  it('keeps a departed member expenses in balances and allows editing them', async () => {
    const res = await as(carol).post(`/api/groups/${group}/expenses`, { ...taxi, amount: 300 });
    const { uri } = await res.json();
    await as(carol).post(`/api/leave/${group}`);
    expect((await storage.membership({ agent: null as any, group, user: carol }))).toBeNull();
    const view = await (await as(alice).get(`/api/groups/${group}`)).json();
    expect(view.balances.EUR).toEqual({ [alice]: -100, [bob]: -100, [carol]: 200 });
    expect(view.people[carol]).toBe('carol.test');
    expect((await as(alice).put(`/api/groups/${group}/items`, { uri, ...taxi, amount: 600 })).status).toBe(201);
  });

  it("serves avatars for the group's people", async () => {
    const view = await (await as(alice).get(`/api/groups/${group}`)).json();
    expect(view.avatars).toEqual({ [alice]: 'https://cdn.test/alice.jpg' });
  });

  it("includes the signed-in user's avatar", async () => {
    expect((await (await as(alice).get('/api/me')).json()).avatar).toBe('https://cdn.test/alice.jpg');
    expect(await (await as(bob).get('/api/me')).json()).not.toHaveProperty('avatar');
    expect(await (await as(bob).get('/api/me')).json()).not.toHaveProperty('displayName');
  });

  it('refuses a member who just left, even with membership cached', async () => {
    const cached = new CachedDirectory(storage);
    const db = openDatabase(':memory:');
    app = createApp({
      auth,
      finder: new FakeFinder(),
      welcome: new SqliteWelcome(openDatabase(':memory:')),
      pendingSetup: new SqlitePendingSetup(openDatabase(':memory:')),
      storage: cached,
      ledger: new MigratingLedger(new SqliteLedger(db), cached),
      history: new HistoryService(new SqliteConfirmations(db), history),
      preferences,
      config: { cookieSecret: secret, webUrl: 'http://web.test', publicUrl: 'http://api.test' }
    });
    expect((await as(carol).get(`/api/groups/${group}`)).status).toBe(200);
    await as(carol).post(`/api/leave/${group}`);
    // A group session that outlived the leave, say from another tab connecting again.
    auth.connect(carol, group);
    const res = await as(carol).get(`/api/groups/${group}`);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'NotAMember' });
  });

  it('serves balances with simplified transfers per currency', async () => {
    await as(alice).post(`/api/groups/${group}/expenses`, taxi);
    await as(bob).post(`/api/groups/${group}/payments`, { to: alice, amount: 300, currency: 'EUR' });
    const view = await (await as(alice).get(`/api/groups/${group}`)).json();
    expect(view.transfers).toEqual([{ currency: 'EUR', from: carol, to: alice, amount: 300 }]);
    expect(view.me).toEqual({ did: alice, roles: ['admin', 'member'], isAdmin: true });
  });
});

describe('summary', () => {
  it('sums my net balance and the money spent since a date, per connected group and currency', async () => {
    await as(alice).post(`/api/groups/${group}/expenses`, taxi);
    await as(bob).post(`/api/groups/${group}/expenses`, { ...taxi, amount: 300, currency: 'USD', paidBy: bob });
    await as(bob).post(`/api/groups/${group}/payments`, { to: alice, amount: 300, currency: 'EUR' });
    const body = await (await as(alice).get('/api/summary?since=2026-12-01T00:00:00.000Z')).json();
    expect(body.groups).toEqual([
      {
        did: group,
        handle: 'trip.groups.test',
        displayName: 'Trip',
        members: 3,
        balance: { EUR: 300, USD: -100 },
        spent: { EUR: 900, USD: 300 },
        pending: 1
      }
    ]);
  });

  it('counts nothing spent before the date and leaves out groups without a session', async () => {
    await as(alice).post(`/api/groups/${group}/expenses`, taxi);
    const later = await (await as(alice).get('/api/summary?since=2027-01-01T00:00:00.000Z')).json();
    expect(later.groups[0].spent).toEqual({});
    auth.groupSessions.delete(alice);
    const none = await (await as(alice).get('/api/summary')).json();
    expect(none.groups).toEqual([]);
  });
});

describe('history', () => {
  const rkeyOf = (uri: string) => uri.slice(uri.lastIndexOf('/') + 1);
  const view = async (user: string) => (await as(user).get(`/api/groups/${group}`)).json();
  const add = async (user = alice, body: object = taxi) => {
    const res = await as(user).post(`/api/groups/${group}/expenses`, body);
    return (await res.json()) as { uri: string; cid: string };
  };
  const confirm = (user: string, item: { uri: string; cid: string }) => as(user).post(`/api/groups/${group}/items/confirm`, item);
  const entryOf = (user: string, uri: string) => history.entries.get(user)?.get(rkeyOf(uri));

  it("adding an expense writes the adder's history; bob sees it unconfirmed in GET /api/groups/:g", async () => {
    const { uri } = await add();
    expect(entryOf(alice, uri)).toMatchObject({ status: 'active', myShare: 300, addedBy: alice });
    expect((await view(alice)).confirmations[uri]).toEqual({ mine: null, waiting: [bob, carol] });
    expect((await view(bob)).confirmations[uri]).toEqual({ mine: 'unconfirmed', waiting: [bob, carol] });
  });

  it("adding still answers 201 when the adder's history write fails, and shows it unconfirmed for them", async () => {
    history.refuse = 'consent';
    const logs = captureLogs();
    const res = await as(alice).post(`/api/groups/${group}/expenses`, taxi);
    expect(logs.entries()).toContainEqual(expect.objectContaining({ event: 'history.write', level: 'warn', user: alice }));
    logs.restore();
    expect(res.status).toBe(201);
    const { uri } = await res.json();
    expect((await view(alice)).confirmations[uri].mine).toBe('unconfirmed');
  });

  it("adding answers 201 without waiting for a slow history write, and logs it once", async () => {
    const db = openDatabase(':memory:');
    const stuck = new MemoryHistory();
    let started = 0;
    stuck.put = () => {
      started++;
      return new Promise(() => {});
    };
    app = createApp({
      auth,
      finder: new FakeFinder(),
      welcome: new SqliteWelcome(openDatabase(':memory:')),
      pendingSetup: new SqlitePendingSetup(openDatabase(':memory:')),
      storage,
      ledger: new MigratingLedger(new SqliteLedger(db), storage),
      history: new HistoryService(new SqliteConfirmations(db), stuck),
      preferences,
      config: { cookieSecret: secret, webUrl: 'http://web.test', publicUrl: 'http://api.test' },
      historyTimeoutMs: 20
    });
    const logs = captureLogs();
    const t0 = Date.now();
    const res = await as(alice).post(`/api/groups/${group}/expenses`, taxi);
    expect(res.status).toBe(201);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(started).toBe(1);
    const timeouts = logs.entries().filter((e) => e.event === 'history.timeout');
    logs.restore();
    expect(timeouts).toEqual([expect.objectContaining({ user: alice, timeoutMs: 20 })]);
  });

  it('adding skips history silently when the adder has no personal session', async () => {
    auth.personalAgent = async () => null as never;
    expect((await as(alice).post(`/api/groups/${group}/expenses`, taxi)).status).toBe(201);
    expect(history.puts).toBe(0);
  });

  it('a payment gets no history entry and no confirmations', async () => {
    const res = await as(bob).post(`/api/groups/${group}/payments`, { to: alice, amount: 300, currency: 'EUR' });
    expect(res.status).toBe(201);
    expect(history.puts).toBe(0);
    expect((await view(alice)).confirmations).toEqual({});
  });

  it('bob confirms: 200, his entry has myShare, and confirmations show him no longer waiting', async () => {
    const item = await add();
    const res = await confirm(bob, item);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(entryOf(bob, item.uri)).toMatchObject({ myShare: 300, status: 'active', group: { did: group, name: 'Trip' } });
    expect((await view(bob)).confirmations[item.uri]).toEqual({ mine: null, waiting: [carol] });
  });

  it('confirming twice leaves one confirmation and one PDS record', async () => {
    const item = await add();
    await confirm(bob, item);
    await confirm(bob, item);
    expect(history.entries.get(bob)!.size).toBe(1);
    expect((await view(bob)).confirmations[item.uri]).toEqual({ mine: null, waiting: [carol] });
  });

  it('confirm with a stale cid answers 409 and writes nothing', async () => {
    const item = await add();
    const before = history.puts;
    const res = await confirm(bob, { uri: item.uri, cid: 'bafkreistale' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'Changed' });
    expect(history.puts).toBe(before);
  });

  it('confirm by carol, who is not in the expense, answers 403 NotAParticipant and writes nothing', async () => {
    const item = await add(alice, { ...taxi, split: { $type: 'at.afterm.expense#equal', participants: [alice, bob] } });
    const before = history.puts;
    const res = await confirm(carol, item);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: 'NotAParticipant' });
    expect(history.puts).toBe(before);
  });

  it('confirm without the scope answers 403 ConsentRequired', async () => {
    const item = await add();
    history.refuse = 'consent';
    const logs = captureLogs();
    const res = await confirm(bob, item);
    expect(logs.entries().some((e) => e.level === 'warn')).toBe(true);
    logs.restore();
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: 'ConsentRequired' });
  });

  it('confirm without a personal session answers 401 AuthRequired', async () => {
    const item = await add();
    auth.personalAgent = async () => null as never;
    const res = await confirm(bob, item);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'AuthRequired' });
  });

  it('confirm of an unknown item or a payment answers 404', async () => {
    const pay = await (await as(bob).post(`/api/groups/${group}/payments`, { to: alice, amount: 300, currency: 'EUR' })).json();
    expect((await confirm(alice, pay)).status).toBe(404);
    expect((await confirm(alice, { uri: 'at://nope', cid: 'x' })).status).toBe(404);
  });

  it('alice edits: alice stays confirmed, bob sees changed', async () => {
    const item = await add();
    await confirm(bob, item);
    const res = await as(alice).put(`/api/groups/${group}/items`, { ...taxi, uri: item.uri, amount: 1200 });
    expect(res.status).toBe(201);
    expect(entryOf(alice, item.uri)).toMatchObject({ amount: 1200, myShare: 400 });
    expect(entryOf(alice, item.uri)!.previous).toHaveLength(1);
    const v = await view(bob);
    expect(v.confirmations[item.uri].mine).toBe('changed');
    expect((await view(alice)).confirmations[item.uri].mine).toBeNull();
  });

  it('alice deletes after bob confirmed: bob sees removed; acknowledging writes status deleted', async () => {
    const item = await add();
    await confirm(bob, item);
    await as(alice).del(`/api/groups/${group}/items`, { uri: item.uri });
    expect(entryOf(alice, item.uri)).toMatchObject({ status: 'deleted' });
    const v = await view(bob);
    expect(v.confirmations[item.uri].mine).toBe('removed');
    const current = v.items.find((i: any) => i.uri === item.uri);
    expect((await confirm(bob, { uri: item.uri, cid: current.versionCid })).status).toBe(200);
    expect(entryOf(bob, item.uri)).toMatchObject({ status: 'deleted', myShare: 300 });
    expect((await view(bob)).confirmations[item.uri].mine).toBeNull();
  });

  it('an edit removing bob after he confirmed: bob sees removed; acknowledging writes removedMe', async () => {
    const item = await add();
    await confirm(bob, item);
    await as(alice).put(`/api/groups/${group}/items`, {
      ...taxi,
      uri: item.uri,
      split: { $type: 'at.afterm.expense#equal', participants: [alice, carol] }
    });
    const v = await view(bob);
    expect(v.confirmations[item.uri].mine).toBe('removed');
    const current = v.items.find((i: any) => i.uri === item.uri);
    expect((await confirm(bob, { uri: item.uri, cid: current.versionCid })).status).toBe(200);
    expect(entryOf(bob, item.uri)).toMatchObject({ status: 'removedMe' });
    expect((await view(bob)).confirmations[item.uri].mine).toBeNull();
  });

  it('an editor who is not in the expense gets no confirmation row and cannot confirm', async () => {
    const item = await add(alice, { ...taxi, split: { $type: 'at.afterm.expense#equal', participants: [alice, bob] } });
    const res = await as(carol).put(`/api/groups/${group}/items`, {
      ...taxi,
      uri: item.uri,
      paidBy: alice,
      amount: taxi.amount + 100,
      split: { $type: 'at.afterm.expense#equal', participants: [alice, bob] }
    });
    expect(res.status).toBe(201);
    expect(history.entries.get(carol)).toBeUndefined();
    const current = (await view(carol)).items.find((i: any) => i.uri === item.uri);
    const c = await confirm(carol, { uri: item.uri, cid: current.versionCid });
    expect(c.status).toBe(403);
    expect(await c.json()).toMatchObject({ error: 'NotAParticipant' });
  });

  it('someone added by an edit sees unconfirmed', async () => {
    const item = await add(alice, { ...taxi, split: { $type: 'at.afterm.expense#equal', participants: [alice, bob] } });
    await as(alice).put(`/api/groups/${group}/items`, { ...taxi, uri: item.uri });
    expect((await view(carol)).confirmations[item.uri].mine).toBe('unconfirmed');
  });

  it('summary counts pending expenses per group', async () => {
    await add();
    await add(bob, { ...taxi, title: 'Lunch' });
    const body = await (await as(alice).get('/api/summary')).json();
    expect(body.groups[0].pending).toBe(1);
    expect((await (await as(carol).get('/api/summary')).json()).groups[0].pending).toBe(2);
  });
});

describe('past expenses', () => {
  const add = async (body: object = taxi) =>
    (await (await as(alice).post(`/api/groups/${group}/expenses`, body)).json()) as { uri: string; cid: string };
  const cidOf = async (uri: string) =>
    ((await (await as(bob).get(`/api/groups/${group}`)).json()).items.find((i: any) => i.uri === uri)).versionCid as string;
  // As the backfill leaves them: confirmed, not in the person's history.
  const seed = async (uri: string, user = bob) => {
    confirmations.upsert({ group, uri, user, cid: await cidOf(uri), historyUri: null, confirmedAt: '2026-12-10T00:00:00.000Z' });
  };
  const past = (user = bob) => as(user).post('/api/history/past', {});
  const remaining = async (user = bob) => (await (await as(user).get('/api/history/past')).json()).remaining;

  it('writes seeded rows in batches of 10 and remaining goes to 0', async () => {
    for (let i = 0; i < 12; i++) await seed((await add({ ...taxi, title: `T${i}` })).uri);
    expect(await remaining()).toBe(12);
    const first = await past();
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ written: 10, processed: 10, failed: 0, remaining: 2 });
    expect(await (await past()).json()).toEqual({ written: 2, processed: 2, failed: 0, remaining: 0 });
    expect(history.entries.get(bob)!.size).toBe(12);
    expect(await (await past()).json()).toEqual({ written: 0, processed: 0, failed: 0, remaining: 0 });
  });

  it('drops the row of an expense deleted since the backfill and does not write it', async () => {
    const { uri } = await add();
    await seed(uri);
    await as(alice).del(`/api/groups/${group}/items`, { uri });
    expect(await (await past()).json()).toEqual({ written: 0, processed: 1, failed: 0, remaining: 0 });
    expect(history.entries.get(bob)).toBeUndefined();
    expect(confirmations.get(uri, bob)).toBeUndefined();
  });

  it('drops the row when an edit removed the user', async () => {
    const { uri } = await add();
    await seed(uri);
    await as(alice).put(`/api/groups/${group}/items`, {
      ...taxi,
      uri,
      split: { $type: 'at.afterm.expense#equal', participants: [alice, carol] }
    });
    expect(await (await past()).json()).toEqual({ written: 0, processed: 1, failed: 0, remaining: 0 });
    expect(history.entries.get(bob)).toBeUndefined();
  });

  it('drops the row of an expense edited since, which then shows as unconfirmed', async () => {
    const { uri } = await add();
    await seed(uri);
    await as(alice).put(`/api/groups/${group}/items`, { ...taxi, uri, amount: 1200 });
    expect(await (await past()).json()).toEqual({ written: 0, processed: 1, failed: 0, remaining: 0 });
    expect(history.entries.get(bob)).toBeUndefined();
    expect((await (await as(bob).get(`/api/groups/${group}`)).json()).confirmations[uri].mine).toBe('unconfirmed');
  });

  it('counts dropped rows in processed, so a batch of only dropped rows is still progress', async () => {
    const uris: string[] = [];
    for (let i = 0; i < 12; i++) uris.push((await add({ ...taxi, title: `T${i}` })).uri);
    for (const uri of uris) await seed(uri);
    // Same seeding time, so batches go by uri.
    for (const uri of [...uris].sort().slice(0, 10)) await as(alice).del(`/api/groups/${group}/items`, { uri });
    expect(await (await past()).json()).toEqual({ written: 0, processed: 10, failed: 0, remaining: 2 });
    expect(await (await past()).json()).toEqual({ written: 2, processed: 2, failed: 0, remaining: 0 });
  });

  it('answers ConsentRequired without writing when the scope is missing', async () => {
    await seed((await add()).uri);
    const before = history.puts;
    history.refuse = 'consent';
    const res = await past();
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: 'ConsentRequired' });
    expect(history.puts).toBe(before);
    history.refuse = '';
    expect(await remaining()).toBe(1);
  });

  describe('a row the PDS refuses', () => {
    const refuse = (bad: string, error: StorageError) => {
      const put = history.put.bind(history);
      history.put = async (p, rkey, entry) => {
        if (rkey === rkeyOf(bad)) throw error;
        return put(p, rkey, entry);
      };
    };
    const rkeyOf = (uri: string) => uri.slice(uri.lastIndexOf('/') + 1);
    const three = async () => {
      const uris: string[] = [];
      for (let i = 0; i < 3; i++) uris.push((await add({ ...taxi, title: `T${i}` })).uri);
      for (const uri of uris) await seed(uri);
      return uris.sort();
    };

    it('is skipped and counted as failed; the rest of the batch is written; later batches leave it out', async () => {
      const [bad, ...good] = await three();
      refuse(bad!, new StorageError(400, 'InvalidRecord'));
      expect(await (await past()).json()).toEqual({ written: 2, processed: 2, failed: 1, remaining: 1 });
      for (const uri of good) expect(confirmations.get(uri, bob)!.historyUri).not.toBeNull();
      expect(confirmations.get(bad!, bob)).toMatchObject({ historyUri: null });
      const puts = history.puts;
      expect(await (await past()).json()).toEqual({ written: 0, processed: 0, failed: 0, remaining: 1 });
      expect(history.puts).toBe(puts);
    });

    for (const status of [401, 429]) {
      it(`a ${status} stops the batch with 502 and the row is tried again next time`, async () => {
        const [bad] = await three();
        const put = history.put.bind(history);
        refuse(bad!, new StorageError(status, 'Nope'));
        const res = await past();
        expect(res.status).toBe(502);
        expect(await res.json()).toEqual({ error: 'UpstreamFailure', written: 0, processed: 0, failed: 0, remaining: 3 });
        history.put = put;
        expect(await (await past()).json()).toEqual({ written: 3, processed: 3, failed: 0, remaining: 0 });
      });
    }

    it('a 5xx still stops the batch with 502', async () => {
      const [bad] = await three();
      refuse(bad!, new StorageError(503, 'Unavailable'));
      const res = await past();
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: 'UpstreamFailure', written: 0, processed: 0, failed: 0, remaining: 3 });
    });
  });

  it('answers 401 without a personal session', async () => {
    auth.personalAgent = async () => null as never;
    expect((await past()).status).toBe(401);
    expect(await (await as(bob).get('/api/history/past')).json()).toEqual({ error: 'AuthRequired' });
  });

  it('running again after a failure picks up only rows still not in history', async () => {
    const a = (await add({ ...taxi, title: 'A' })).uri;
    const b = (await add({ ...taxi, title: 'B' })).uri;
    await seed(a);
    await seed(b);
    const put = history.put.bind(history);
    let n = 0;
    history.put = async (...args) => {
      if (++n === 2) throw new Error('pds down');
      return put(...args);
    };
    const res = await past();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'UpstreamFailure', written: 1, processed: 1, failed: 0, remaining: 1 });
    history.put = put;
    const puts = history.puts;
    expect(await (await past()).json()).toEqual({ written: 1, processed: 1, failed: 0, remaining: 0 });
    expect(history.puts).toBe(puts + 1);
  });

  it('leaves rows of a group without a session alone, and counts them as remaining', async () => {
    const { uri } = await add();
    await seed(uri);
    auth.groupSessions.delete(bob);
    expect(await (await past()).json()).toEqual({ written: 0, processed: 0, failed: 0, remaining: 1 });
    expect(confirmations.get(uri, bob)).toBeDefined();
    auth.connect(bob, group);
    expect(await (await past()).json()).toEqual({ written: 1, processed: 1, failed: 0, remaining: 0 });
  });

  it('skips groups the user has left but still holds a session for, and writes the rest', async () => {
    const other = 'did:plc:group2000000000000000000';
    for (const [u, roles] of [[alice, ['admin', 'member']], [bob, ['member']]] as const) {
      storage.addMember(other, u, [...roles]);
      auth.connect(u, other);
    }
    const left = (await add()).uri;
    await seed(left);
    const kept = (await (await as(alice).post(`/api/groups/${other}/expenses`, { ...taxi, split: { $type: 'at.afterm.expense#equal', participants: [alice, bob] } })).json()).uri as string;
    const items = (await (await as(alice).get(`/api/groups/${other}`)).json()).items;
    confirmations.upsert({
      group: other,
      uri: kept,
      user: bob,
      cid: items.find((i: any) => i.uri === kept).versionCid,
      historyUri: null,
      confirmedAt: '2026-12-10T00:00:00.000Z'
    });
    storage.memberships.get(group)!.delete(bob);
    const res = await past();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ written: 1, processed: 1, failed: 0, remaining: 1 });
    expect(confirmations.get(left, bob)).toBeDefined();
    expect(confirmations.get(kept, bob)!.historyUri).not.toBeNull();
  });
});

describe('the welcome screen', () => {
  it('remembers the welcome screen was seen', async () => {
    expect(await (await as(alice).get('/api/welcome')).json()).toEqual({ seen: false });
    expect(await (await as(alice).put('/api/welcome', {})).json()).toEqual({ seen: true });
    expect(await (await as(alice).get('/api/welcome')).json()).toEqual({ seen: true });
    expect(await (await as(bob).get('/api/welcome')).json()).toEqual({ seen: false });
  });

  it('needs a signed-in user for the welcome screen', async () => {
    expect((await as(null).get('/api/welcome')).status).toBe(401);
    expect((await as(null).put('/api/welcome', {})).status).toBe(401);
  });
});

describe('searching other hosts for a person\'s groups', () => {
  const elsewhere = 'did:plc:else00000000000000000000';
  const found: Found = { groups: [{ did: elsewhere, handle: 'club.other.test', host: 'other.test' }, { did: group, host: 'host.test' }], incomplete: false };
  let choice: SqliteGroupSearch;
  let find: ReturnType<typeof vi.fn<(p: { user: string }) => Promise<Found>>>;
  let forget: ReturnType<typeof vi.fn<(user: string) => void>>;
  const build = () => {
    const db = openDatabase(':memory:');
    choice = new SqliteGroupSearch(db);
    find = vi.fn(async () => found);
    forget = vi.fn();
    return createApp({
      auth,
      finder,
      welcome: new SqliteWelcome(openDatabase(':memory:')),
      pendingSetup: new SqlitePendingSetup(openDatabase(':memory:')),
      storage,
      ledger: new MigratingLedger(new SqliteLedger(db), storage),
      history: new HistoryService(new SqliteConfirmations(db), history),
      preferences,
      config: { cookieSecret: secret, webUrl: 'http://web.test', publicUrl: 'http://api.test' },
      groupSearch: { choice, search: { find, forget } }
    });
  };
  const withSearch = () => {
    app = build();
  };

  it('is unavailable without a directory', async () => {
    expect(await (await as(alice).get('/api/group-search')).json()).toEqual({ search: 'unavailable' });
    expect(await (await as(alice).get('/api/found-groups')).json()).toEqual({ search: 'unavailable', groups: [], incomplete: false });
    expect((await as(alice).put('/api/group-search', { on: true })).status).toBe(404);
  });

  it('never searches before a yes', async () => {
    withSearch();
    for (const state of ['ask', 'off']) {
      if (state === 'off') choice.set(alice, false);
      expect(await (await as(alice).get('/api/group-search')).json()).toEqual({ search: state });
      expect(await (await as(alice).get('/api/found-groups')).json()).toEqual({ search: state, groups: [], incomplete: false });
    }
    expect(find).not.toHaveBeenCalled();
  });

  it('searches after a yes', async () => {
    withSearch();
    expect(await (await as(alice).put('/api/group-search', { on: true })).json()).toEqual({ search: 'on' });
    const res = await as(alice).get('/api/found-groups');
    expect(await res.json()).toEqual({
      search: 'on',
      groups: [{ did: elsewhere, handle: 'club.other.test', host: 'other.test' }],
      incomplete: false
    });
    expect(find).toHaveBeenCalledWith(expect.objectContaining({ user: alice }));
  });

  it('leaves out groups that are already connected', async () => {
    withSearch();
    choice.set(alice, true);
    auth.connect(alice, elsewhere);
    const body = await (await as(alice).get('/api/found-groups')).json();
    expect(body.groups).toEqual([]);
    expect(find).toHaveBeenCalled();
  });

  it('lets hosts take turns with the groups left', async () => {
    withSearch();
    choice.set(alice, true);
    const on = (host: string, ...names: string[]) =>
      names.map((name) => ({ did: `did:plc:${name}`.padEnd(32, '0'), displayName: name, host }));
    const [big, small] = [on('big.test', 'a1', 'a2', 'a3', 'a4'), on('small.test', 'b1', 'b2', 'b3')];
    find.mockResolvedValue({ groups: [big[0]!, small[0]!, big[1]!, small[1]!, big[2]!, small[2]!, big[3]!], incomplete: false });
    auth.connect(alice, small[0]!.did);
    auth.connect(alice, small[1]!.did);
    const body = await (await as(alice).get('/api/found-groups')).json();
    expect(body.groups.map((g: { displayName: string }) => g.displayName)).toEqual(['a1', 'b3', 'a2', 'a3', 'a4']);
  });

  it('leaves out a group connected while the search ran', async () => {
    withSearch();
    choice.set(alice, true);
    let release!: (f: Found) => void;
    find.mockReturnValueOnce(new Promise<Found>((r) => (release = r)));
    const pending = as(alice).get('/api/found-groups');
    await vi.waitFor(() => expect(find).toHaveBeenCalled());
    auth.connect(alice, elsewhere);
    release(found);
    expect((await (await pending).json()).groups).toEqual([]);
  });

  it('answers 401 to found groups without a personal session', async () => {
    withSearch();
    choice.set(alice, true);
    auth.noPersonal.add(alice);
    expect((await as(alice).get('/api/found-groups')).status).toBe(401);
    expect(find).not.toHaveBeenCalled();
  });

  it('shows nothing when turned off mid-search', async () => {
    withSearch();
    choice.set(alice, true);
    let release!: (f: Found) => void;
    find.mockReturnValueOnce(new Promise<Found>((r) => (release = r)));
    const pending = as(alice).get('/api/found-groups');
    await vi.waitFor(() => expect(find).toHaveBeenCalled());
    await as(alice).put('/api/group-search', { on: false });
    release(found);
    expect(await (await pending).json()).toEqual({ search: 'off', groups: [], incomplete: false });
  });

  it('does not search when turned off while waiting for the personal session', async () => {
    withSearch();
    choice.set(alice, true);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const real = auth.personalAgent.bind(auth);
    let first = true;
    auth.personalAgent = async (user: string) => {
      if (first) {
        first = false;
        await gate;
      }
      return real(user);
    };
    const pending = as(alice).get('/api/found-groups');
    await vi.waitFor(() => expect(first).toBe(false));
    await as(alice).put('/api/group-search', { on: false });
    open();
    expect(await (await pending).json()).toEqual({ search: 'off', groups: [], incomplete: false });
    expect(find).not.toHaveBeenCalled();
  });

  it('forgets on opt-out, sign-out and leaving', async () => {
    withSearch();
    await as(alice).put('/api/group-search', { on: true });
    expect(forget).not.toHaveBeenCalled();
    await as(alice).put('/api/group-search', { on: false });
    expect(forget).toHaveBeenLastCalledWith(alice);
    forget.mockClear();
    await as(alice).post('/api/logout');
    expect(forget).toHaveBeenCalledWith(alice);
    forget.mockClear();
    await as(carol).post(`/api/leave/${group}`);
    expect(forget).toHaveBeenCalledWith(carol);
  });

  it('keeps the search when leaving fails', async () => {
    withSearch();
    storage.leaveGroup = async () => {
      throw new StorageError(502, 'UpstreamFailure');
    };
    expect((await as(carol).post(`/api/leave/${group}`)).status).toBe(502);
    expect(forget).not.toHaveBeenCalled();
  });

  it('refuses a choice that is not true or false', async () => {
    withSearch();
    expect((await as(alice).put('/api/group-search', { on: 'yes' })).status).toBe(400);
    expect(choice.get(alice)).toBe('ask');
  });

  it('needs a signed-in user', async () => {
    withSearch();
    expect((await as(null).get('/api/group-search')).status).toBe(401);
    expect((await as(null).put('/api/group-search', { on: true })).status).toBe(401);
    expect((await as(null).get('/api/found-groups')).status).toBe(401);
  });
});
