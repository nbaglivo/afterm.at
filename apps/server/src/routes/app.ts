import {
  type Did,
  type ExpenseDraft,
  type LedgerItem,
  type PaymentDraft,
  buildExpense,
  buildPayment,
  pendingStatus,
  resolveLedger,
  splitMembers
} from '@afterm.at/shared';
import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { httpInstrumentationMiddleware } from '@hono/otel';
import { trace } from '@opentelemetry/api';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { SESSION_COOKIE, SESSION_TTL_MS, signSession, verifySession } from '../auth/cookie.ts';
import { type AuthService, SignupUnsupported } from '../auth/oauth.ts';
import { type From, isFrom } from '../auth/state.ts';
import { createExpenses, markDraftSensitive, markPaymentSensitive, stripStamp, validSplit } from '../expenses/service.ts';
import { type McpDeps, mcpRoutes } from '../mcp/server.ts';
import { type OAuthDeps, oauthRoutes } from '../oauth/routes.ts';
import type { AvatarLookup, DisplayNameLookup } from '../profiles.ts';
import type { HistoryService } from '../history/service.ts';
import type { GroupFinder } from '../groups/finder.ts';
import { type GroupSearch, inTurns } from '../groups/search.ts';
import type { SqliteGroupSearch } from '../storage/group-search.ts';
import type { SqliteWelcome } from '../storage/welcome.ts';
import { StorageError } from '../storage/errors.ts';
import type { LedgerStore } from '../storage/ledger.ts';
import { isLanguage } from '../storage/preferences.ts';
import { withSensitiveScope } from '../telemetry/redact.ts';
import { stripQuery } from '../telemetry/sdk.ts';
import type {
  GroupInfo,
  GroupSession,
  GroupStorage,
  LedgerWrite,
  Member,
  PersonalSession,
  PreferenceStorage
} from '../storage/types.ts';
import { redactedError, reportError } from '../telemetry/errors.ts';
import { log } from '../telemetry/log.ts';

export type AppConfig = {
  cookieSecret: string;
  webUrl: string;
  publicUrl: string;
  /** The group host's web console; left out, groups link to no console. */
  groupConsoleUrl?: string;
};
type Deps = {
  auth: AuthService;
  /** Finds a group on any host, and the host it lives on. */
  finder: Pick<GroupFinder, 'lookup' | 'hostServiceDid'>;
  storage: GroupStorage & { forget?(group: string, user: string): void };
  ledger: LedgerStore;
  history: HistoryService;
  preferences: PreferenceStorage;
  config: AppConfig;
  /** Profile pictures by DID; none when left out. */
  avatars?: AvatarLookup;
  /** Profile display names by DID; none when left out. */
  displayNames?: DisplayNameLookup;
  /** How long boot waits for the saved language before going on without it. */
  preferencesTimeoutMs?: number;
  /** How long a ledger write waits for the writer's history entry before answering; the entry still finishes. */
  historyTimeoutMs?: number;
  /** The authorization server for MCP clients; left out, its routes don't exist. */
  oauth?: OAuthDeps;
  /** The MCP endpoint at /mcp; left out, it doesn't exist. */
  mcp?: McpDeps;
  /** Who has seen the welcome screen. */
  welcome: Pick<SqliteWelcome, 'seen' | 'markSeen'>;
  /** The person's choice and the search it allows; left out, there is no offer, switch or search. */
  groupSearch?: { choice: Pick<SqliteGroupSearch, 'get' | 'set'>; search: Pick<GroupSearch, 'find' | 'forget'> };
};
const LOGIN_COOKIE = 'afterm_login';
const RETURN_COOKIE = 'afterm_return';
/** Where sign-in may send someone back to: only the assistant approval page. */
const RETURN_TO = /^\/authorize\?request=[A-Za-z0-9_-]{1,64}$/;
/** The web page each group sign-in returns to. */
const RETURN_PAGE: Record<From, string> = {
  groups: '/groups?',
  'welcome-find': '/?welcome=find&',
  'welcome-add': '/?welcome=add&'
};
export type Env = { Variables: { user: string; session: GroupSession; member: Member } };

/** One handle label: lowercase letters, digits and inner hyphens, as hosts make group handles from. */
const isLabel = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(v);
const isGroupName = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0 && [...new Intl.Segmenter().segment(v.trim())].length <= 64;

const isDid = (v: unknown): v is string => typeof v === 'string' && /^did:[a-z]+:[A-Za-z0-9._:%-]+$/.test(v);

/** Only the content a member may send; createdBy and createdAt never come from the client. */
function expenseDraft(body: any): ExpenseDraft {
  const draft: ExpenseDraft = {
    title: String(body?.title ?? ''),
    amount: body?.amount,
    currency: String(body?.currency ?? ''),
    split: body?.split
  };
  if (body?.description) draft.description = String(body.description);
  if (body?.paidBy) draft.paidBy = String(body.paidBy);
  return draft;
}

function paymentDraft(body: any): PaymentDraft {
  const draft: PaymentDraft = { to: String(body?.to ?? ''), amount: body?.amount, currency: String(body?.currency ?? '') };
  if (body?.from) draft.from = String(body.from);
  if (body?.note) draft.note = String(body.note);
  return draft;
}

export function createApp({
  auth,
  finder,
  storage,
  ledger,
  history,
  preferences,
  config,
  avatars = async () => ({}),
  displayNames = async () => ({}),
  preferencesTimeoutMs = 1500,
  historyTimeoutMs = 3000,
  oauth,
  mcp,
  welcome,
  groupSearch
}: Deps) {
  const app = new Hono<Env>();
  const expenses = createExpenses({ auth, storage, ledger, history, historyTimeoutMs });
  const secure = config.publicUrl.startsWith('https:');

  app.use(httpInstrumentationMiddleware({ serviceName: 'afterm-server', getUrlFull: (c) => stripQuery(c.req.url) }));
  app.use((_c, next) => withSensitiveScope(next));

  app.onError((err, c) => {
    c.error = redactedError(err);
    if (err instanceof StorageError) {
      reportError('http.storage-error', err, { method: c.req.method, route: c.req.routePath, status: err.status }, 'warn');
      const status = (err.status >= 400 && err.status < 600 ? err.status : 502) as ContentfulStatusCode;
      return c.json({ error: err.error, message: err.message }, status);
    }
    reportError('http.unhandled', err, { method: c.req.method, route: c.req.routePath });
    return c.json({ error: 'InternalError', message: 'Something went wrong' }, 500);
  });

  // Outside /api: bearer tokens, not the session cookie.
  if (mcp) app.route('/', mcpRoutes(mcp));

  // Mutations must be JSON: a cross-site form can't send that without CORS.
  app.use('/api/*', async (c, next) => {
    if (c.req.method !== 'GET' && !c.req.header('content-type')?.startsWith('application/json')) {
      return c.json({ error: 'UnsupportedMediaType' }, 415);
    }
    await next();
  });

  const userOf = (c: Context) => verifySession(getCookie(c, SESSION_COOKIE), config.cookieSecret);
  // The cookie's user, while they still hold a personal session: logging out ends it.
  const signedInUser = async (c: Context) => {
    const user = userOf(c);
    return user && (await auth.signedIn(user)) ? user : null;
  };
  const body = async (c: Context) => c.req.json().catch(() => ({}));
  const returnUrl = (from: From, outcome: Record<string, string>) =>
    `${config.webUrl}${RETURN_PAGE[from]}${new URLSearchParams(outcome)}`;

  // OAuth client metadata (confidential client in production).
  app.get('/oauth-client-metadata.json', (c) => c.json(auth.clientMetadata));
  app.get('/jwks.json', (c) => c.json(auth.jwks));

  app.post('/api/login', async (c) => {
    const { handle, returnTo } = await body(c);
    if (typeof handle !== 'string' || !handle.trim()) return c.json({ error: 'InvalidHandle' }, 400);
    try {
      const nonce = randomBytes(16).toString('base64url');
      const url = await auth.loginUrl(handle.trim(), nonce);
      setCookie(c, LOGIN_COOKIE, nonce, { httpOnly: true, secure, sameSite: 'Lax', path: '/oauth', maxAge: 600 });
      if (typeof returnTo === 'string' && RETURN_TO.test(returnTo)) {
        setCookie(c, RETURN_COOKIE, returnTo, { httpOnly: true, secure, sameSite: 'Lax', path: '/oauth', maxAge: 600 });
      } else {
        deleteCookie(c, RETURN_COOKIE, { path: '/oauth' });
      }
      return c.json({ url });
    } catch {
      return c.json({ error: 'InvalidHandle', message: 'Could not find that account' }, 400);
    }
  });

  app.post('/api/signup', async (c) => {
    const { provider } = await body(c);
    if (typeof provider !== 'string' || !provider.trim()) return c.json({ error: 'InvalidProvider' }, 400);
    try {
      const nonce = randomBytes(16).toString('base64url');
      const url = await auth.signupUrl(provider, nonce);
      setCookie(c, LOGIN_COOKIE, nonce, { httpOnly: true, secure, sameSite: 'Lax', path: '/oauth', maxAge: 600 });
      return c.json({ url });
    } catch (e) {
      if (e instanceof SignupUnsupported) {
        return c.json(
          {
            error: 'SignupUnsupported',
            message: "That provider can't create accounts from here. Make one on its site, then sign in."
          },
          400
        );
      }
      return c.json({ error: 'InvalidProvider', message: 'Could not reach that provider' }, 400);
    }
  });

  app.get('/oauth/callback', async (c) => {
    try {
      const nonce = getCookie(c, LOGIN_COOKIE);
      deleteCookie(c, LOGIN_COOKIE, { path: '/oauth' });
      const returnTo = getCookie(c, RETURN_COOKIE);
      deleteCookie(c, RETURN_COOKIE, { path: '/oauth' });
      const user = await auth.finishLogin(new URL(c.req.url).searchParams, nonce);
      setCookie(c, SESSION_COOKIE, signSession(user, config.cookieSecret), {
        httpOnly: true,
        secure,
        sameSite: 'Lax',
        path: '/',
        maxAge: SESSION_TTL_MS / 1000
      });
      return c.redirect(`${config.webUrl}${returnTo && RETURN_TO.test(returnTo) ? returnTo : '/'}`);
    } catch {
      return c.redirect(`${config.webUrl}/?error=login`);
    }
  });

  app.get('/oauth/group-callback', async (c) => {
    const user = await signedInUser(c);
    if (!user) return c.redirect(`${config.webUrl}/?error=login`);
    // Set once the group session exists for a sign-in that says where it started.
    let started: { group: string; from: From } | undefined;
    // While a connect's membership is unconfirmed, a failure drops the session again. Not for the retry of a
    // new group: the person made it, and it still needs its setup.
    let unconfirmed = false;
    try {
      const { group, created, from, setup } = await auth.finishGroup(user, new URL(c.req.url).searchParams);
      if (from) started = { group, from };
      unconfirmed = Boolean(from) && !created && !setup;
      if (created) ledger.markNew(group);
      const agent = await auth.groupAgent(user, group);
      // Connecting from a known place only checks membership: nothing is
      // written to the group, unless it is a new one still to be set up.
      if (from && !created) {
        if (!agent && setup) return c.redirect(returnUrl(from, { error: 'groupNotReady', group }));
        const member = agent ? await storage.membership({ agent, user, group }) : null;
        if (!agent || !member) {
          await auth.dropGroup(user, group);
          return c.redirect(returnUrl(from, { error: 'notMember', group }));
        }
        unconfirmed = false;
        if (setup && member.roles.includes('admin')) await storage.setupGroup({ agent, group, user });
        return c.redirect(returnUrl(from, { connected: group }));
      }
      // Setup is idempotent: run it for a new group, and again whenever an
      // admin connects, so a group whose first setup failed can recover.
      if (agent) {
        const session = { agent, group, user };
        if (created || (await storage.membership(session))?.roles.includes('admin')) {
          await storage.setupGroup(session);
        }
      }
      if (from && from !== 'groups') {
        return c.redirect(returnUrl(from, agent ? { connected: group } : { error: 'groupNotReady', group }));
      }
      return c.redirect(`${config.webUrl}/groups/${encodeURIComponent(group)}`);
    } catch (e) {
      reportError('group.setup', e, { user });
      if (started) {
        const { group, from } = started;
        if (unconfirmed) {
          await auth.dropGroup(user, group).catch((err) => reportError('group.drop', err, { user }, 'warn'));
        }
        // Unconfirmed, the membership couldn't be checked. Otherwise it is a new group that still needs its setup.
        return c.redirect(returnUrl(from, { error: unconfirmed ? 'group' : 'groupNotReady', group }));
      }
      const failed = auth.failedGroupState(e);
      if (failed && failed.kind !== 'login' && failed.user === user && failed.from && failed.group) {
        // A retried new group stays a new one, so the next retry still sets it up.
        const isNew = failed.kind === 'create' || failed.setup;
        return c.redirect(returnUrl(failed.from, { error: isNew ? 'groupNotReady' : 'groupSignIn', group: failed.group }));
      }
      return c.redirect(`${config.webUrl}/?error=group`);
    }
  });

  // Everything below needs a signed-in user.
  app.use('/api/*', async (c, next) => {
    if (c.req.path === '/api/login' || c.req.path === '/api/signup') return next();
    const user = await signedInUser(c);
    if (!user) return c.json({ error: 'AuthRequired' }, 401);
    c.set('user', user);
    trace.getActiveSpan()?.setAttribute('user.id', user);
    await next();
  });

  // After the session middleware: /api/oauth/* and /api/connections need a signed-in user; /oauth/* and /.well-known/* stay public.
  if (oauth) app.route('/', oauthRoutes(oauth));

  // A slow or failing PDS never holds up boot: the app goes on with the browser's language.
  const savedLanguage = (p: PersonalSession) =>
    Promise.race([
      preferences.getLanguage(p).catch(() => null),
      new Promise<null>((resolve) => setTimeout(resolve, preferencesTimeoutMs, null).unref?.())
    ]);

  // The saved language comes along so the web app needs no extra request at boot.
  app.get('/api/me', async (c) => {
    const did = c.get('user');
    const personal = await auth.personalAgent(did);
    const [handle, language, avatar, displayName] = await Promise.all([
      auth.handleOf(did),
      personal ? savedLanguage({ agent: personal, user: did }) : null,
      avatars([did]).then((a) => a[did]),
      displayNames([did]).then((n) => n[did])
    ]);
    return c.json({ did, handle, ...(displayName ? { displayName } : {}), language, ...(avatar ? { avatar } : {}) });
  });

  // A session from before the preferences scope gets the PDS's refusal back.
  app.put('/api/preferences', async (c) => {
    const user = c.get('user');
    const { language } = await body(c);
    if (!isLanguage(language)) return c.json({ error: 'InvalidLanguage', message: 'Choose en or es' }, 400);
    const agent = await auth.personalAgent(user);
    if (!agent) return c.json({ error: 'AuthRequired' }, 401);
    await preferences.setLanguage({ agent, user }, language);
    return c.json({ language });
  });

  app.post('/api/logout', async (c) => {
    await auth.logout(c.get('user'));
    groupSearch?.search.forget(c.get('user'));
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  // The groups the host says the person is in, plus any they hold a group
  // session for; `connected` says whether the ledger can be opened yet.
  app.get('/api/groups', async (c) => {
    const user = c.get('user');
    const personal = await auth.personalAgent(user);
    const listed: GroupInfo[] = personal ? await storage.myGroups({ agent: personal, user }).catch(() => []) : [];
    const sessions = new Set(await auth.groupsOf(user));
    const groups = await Promise.all(
      [...new Set([...listed.map((g) => g.did), ...sessions])].map(async (did) => {
        const agent = sessions.has(did) ? await auth.groupAgent(user, did) : null;
        const known = listed.find((g) => g.did === did) ?? { did };
        const info = agent ? await storage.groupInfo({ agent, group: did, user }).catch(() => known) : known;
        return { ...info, connected: Boolean(agent) };
      })
    );
    return c.json({ groups });
  });

  app.get('/api/host', async (c) => c.json({ handleDomain: await storage.handleDomain() }));

  // The person founds the group on the host through their own PDS, then signs
  // the app in as it: the callback sets it up as for any new group.
  app.post('/api/groups', async (c) => {
    const user = c.get('user');
    const { name, handle, from } = await body(c);
    if (!isGroupName(name)) return c.json({ error: 'InvalidName', message: 'Give the group a name of up to 64 characters' }, 400);
    if (!isLabel(handle)) {
      return c.json({ error: 'InvalidHandle', message: 'Use lowercase letters, digits and hyphens' }, 400);
    }
    const personal = await auth.personalAgent(user);
    if (!personal) return c.json({ error: 'AuthRequired' }, 401);
    const { did } = await storage.createGroup({ agent: personal, user }, { name: name.trim(), label: handle });
    ledger.markNew(did);
    // The group exists by now: a sign-in that can't start must not look like a group that wasn't created.
    const url = await auth.createdGroupUrl(user, did, isFrom(from) ? from : undefined).catch((e) => {
      reportError('group.sign-in', e, { user });
      return undefined;
    });
    return c.json({ group: did, ...(url ? { url } : {}) });
  });

  app.post('/api/groups/:group/connect', async (c) => {
    const { from, setup } = await body(c);
    const url = await auth.connectGroupUrl(c.get('user'), c.req.param('group'), {
      ...(isFrom(from) ? { from } : {}),
      ...(setup === true ? { setup: true } : {})
    });
    return c.json({ url });
  });

  app.get('/api/invites', async (c) => {
    const user = c.get('user');
    const agent = await auth.personalAgent(user);
    if (!agent) return c.json({ error: 'AuthRequired' }, 401);
    return c.json({ invites: await storage.pendingInvites({ agent, user }) });
  });

  app.post('/api/invites/:group/accept', async (c) => {
    const user = c.get('user');
    const group = c.req.param('group');
    if (!isDid(group)) return c.json({ error: 'InvalidRequest' }, 400);
    const agent = await auth.personalAgent(user);
    if (!agent) return c.json({ error: 'AuthRequired' }, 401);
    const { invite } = await body(c);
    await storage.acceptInvite({ agent, user }, group, typeof invite === 'string' ? invite : undefined);
    storage.forget?.(group, user);
    // Now a member: they still need their own group session to use the ledger.
    return c.json({ url: await auth.connectGroupUrl(user, group) });
  });

  // Outside /api/groups/*: finding a group needs no membership.
  app.get('/api/group-lookup', async (c) => {
    const found = await finder.lookup(c.req.query('q') ?? '');
    if (!found) return c.json({ error: 'GroupNotFound' }, 404);
    const connected = (await auth.groupsOf(c.get('user'))).includes(found.did);
    return c.json({ ...found, connected });
  });

  app.get('/api/welcome', (c) => c.json({ seen: welcome.seen(c.get('user')) }));

  app.put('/api/welcome', (c) => {
    welcome.markSeen(c.get('user'));
    return c.json({ seen: true });
  });

  app.get('/api/group-search', (c) =>
    c.json({ search: groupSearch ? groupSearch.choice.get(c.get('user')) : 'unavailable' })
  );

  app.put('/api/group-search', async (c) => {
    if (!groupSearch) return c.json({ error: 'NotFound' }, 404);
    const user = c.get('user');
    const { on } = await body(c);
    if (typeof on !== 'boolean') return c.json({ error: 'InvalidRequest', message: 'on must be true or false' }, 400);
    // Saved first: a search already running must find the choice changed when it returns.
    groupSearch.choice.set(user, on);
    if (!on) groupSearch.search.forget(user);
    return c.json({ search: groupSearch.choice.get(user) });
  });

  // Groups on other hosts, only after a yes. Never stored: the result lives in GroupSearch's memory.
  app.get('/api/found-groups', async (c) => {
    if (!groupSearch) return c.json({ search: 'unavailable', groups: [], incomplete: false });
    const user = c.get('user');
    const agent = await auth.personalAgent(user);
    if (!agent) return c.json({ error: 'AuthRequired' }, 401);
    // No await between reading the choice and starting the search, so an opt-out is not overtaken.
    const before = groupSearch.choice.get(user);
    if (before !== 'on') return c.json({ search: before, groups: [], incomplete: false });
    const found = await groupSearch.search.find({ agent, user });
    // Read after the search: a group connected while it ran is no longer a find.
    const connected = new Set(await auth.groupsOf(user));
    const after = groupSearch.choice.get(user);
    if (after !== 'on') return c.json({ search: after, groups: [], incomplete: false });
    // In turns again: a host whose first groups are connected would otherwise come after the others.
    const groups = inTurns(found.groups.filter((g) => !connected.has(g.did)));
    return c.json({ search: after, groups, incomplete: found.incomplete });
  });

  app.post('/api/leave/:group', async (c) => {
    const user = c.get('user');
    const agent = await auth.personalAgent(user);
    if (!agent) return c.json({ error: 'AuthRequired' }, 401);
    const group = c.req.param('group');
    // The group's own host takes the leave; if it can't be found, the configured host tries.
    const hostDid = await finder.hostServiceDid(group).catch(() => undefined);
    await storage.leaveGroup({ agent, user }, group, hostDid);
    storage.forget?.(group, user);
    groupSearch?.search.forget(user);
    // Leaving is the only way a group goes from Afterm.
    await auth.dropGroup(user, group);
    return c.json({ ok: true });
  });

  // Group routes: the user's own group session, and a membership behind it.
  // A confirmation is never enough.
  app.use('/api/groups/:group/*', async (c, next) => {
    if (c.req.path.endsWith('/connect')) return next();
    return member(c, next);
  });
  app.use('/api/groups/:group', member);
  async function member(c: Context<Env>, next: () => Promise<void>) {
    const group = c.req.param('group')!;
    if (!isDid(group)) return c.json({ error: 'InvalidRequest' }, 400);
    const opened = await expenses.open(c.get('user'), group);
    if (!opened.ok) {
      return opened.error === 'NotConnected'
        ? c.json({ error: 'NotConnected', message: 'Connect this group first' }, 403)
        : c.json({ error: 'NotAMember' }, 403);
    }
    c.set('session', opened.session);
    c.set('member', opened.member);
    await next();
  }

  function involved(items: LedgerItem[]): Set<string> {
    const dids = new Set<string>();
    for (const item of items) {
      for (const step of item.history) {
        dids.add(step.createdBy);
        const r: any = step.record;
        if (!r) continue;
        if (r.$type === 'at.afterm.expense') [r.paidBy, ...splitMembers(r.split)].forEach((d) => dids.add(d));
        else [r.from, r.to].forEach((d) => dids.add(d));
      }
    }
    return dids;
  }

  /**
   * The console page that manages the group, for a group on our host. The
   * console names a group by handle, and only knows the groups of its host.
   */
  async function manageUrl(handle: string | undefined): Promise<string | undefined> {
    if (!config.groupConsoleUrl || !handle) return undefined;
    const domain = await storage.handleDomain().catch(() => null);
    if (!domain || !handle.endsWith(domain)) return undefined;
    return new URL(`g/${encodeURIComponent(handle)}/settings`, config.groupConsoleUrl.replace(/\/?$/, '/')).href;
  }

  app.get('/api/groups/:group', async (c) => {
    const s = c.get('session');
    const me = c.get('member');
    const [info, members, view] = await Promise.all([storage.groupInfo(s), storage.members(s), expenses.view(s)]);
    const manage = await manageUrl(info.handle);
    const dids = new Set([...members.map((m) => m.did), ...involved(view.items)]);
    const people: Record<string, string | null> = {};
    const [pictures] = await Promise.all([
      avatars([...dids]),
      ...[...dids].map(async (d) => (people[d] = (await auth.handleOf(d)) ?? null))
    ]);
    return c.json({
      group: info,
      ...(manage ? { manageUrl: manage } : {}),
      me: { did: me.did, roles: me.roles, isAdmin: me.roles.includes('admin') },
      members,
      people,
      avatars: pictures,
      ...view,
      confirmations: history.status(s.group, view.items, me.did as Did)
    });
  });

  // Per connected group: the caller's net balance, what expenses added up to
  // since `since`, per currency. A group that fails to load is left out.
  app.get('/api/summary', async (c) => {
    const user = c.get('user');
    const since = c.req.query('since') ?? '';
    const groups = await Promise.all(
      (await auth.groupsOf(user)).map(async (group) => {
        try {
          const opened = await expenses.open(user, group);
          if (!opened.ok) return null;
          const s = opened.session;
          const [info, members, view] = await Promise.all([storage.groupInfo(s), storage.members(s), expenses.view(s)]);
          const { items } = view;
          const { balance } = expenses.balanceOf(view, user);
          const spent: Record<string, number> = {};
          for (const item of items) {
            if (item.deleted || item.kind !== 'expense' || item.createdAt < since) continue;
            const e = item.current as { amount: number; currency: string };
            spent[e.currency] = (spent[e.currency] ?? 0) + e.amount;
          }
          return { ...info, members: members.length, balance, spent, pending: history.pendingCount(group, items, user as Did) };
        } catch (err) {
          reportError('group.summary', err, { group }, 'warn');
          return null;
        }
      })
    );
    return c.json({ groups: groups.filter((g) => g !== null) });
  });

  app.post('/api/groups/:group/invites', async (c) => {
    if (!c.get('member').roles.includes('admin')) return c.json({ error: 'Forbidden', message: 'Only admins invite' }, 403);
    const { handle, message } = await body(c);
    if (typeof handle !== 'string' || !handle.trim()) return c.json({ error: 'InvalidHandle' }, 400);
    let invitee: string;
    try {
      invitee = await auth.resolveHandle(handle.trim());
    } catch {
      return c.json({ error: 'InvalidHandle', message: 'Could not find that account' }, 400);
    }
    const out = await storage.invite(c.get('session'), invitee, typeof message === 'string' ? message : undefined);
    return c.json({ ...out, did: invitee }, 201);
  });

  // `itemUri` null: not an expense, so no history.
  const write = async (c: Context<Env>, record: LedgerWrite, itemUri?: string | null) => {
    const { uri, cid } = await expenses.write(c.get('session'), record, itemUri);
    return c.json({ uri, cid }, 201);
  };
  const author = (c: Context<Env>, extra?: Iterable<string>) => expenses.author(c.get('session'), extra);
  const findItem = (c: Context<Env>, uri: unknown) => expenses.findItem(c.get('session'), uri);

  app.post('/api/groups/:group/expenses', async (c) => {
    const draft = expenseDraft(await body(c));
    const added = await expenses.addExpense(c.get('session'), draft);
    if (!added.ok) return c.json({ errors: added.errors }, 400);
    return c.json({ uri: added.uri, cid: added.cid }, 201);
  });

  app.post('/api/groups/:group/payments', async (c) => {
    const draft = paymentDraft(await body(c));
    markPaymentSensitive(draft);
    const built = buildPayment(draft, await author(c));
    if (!built.ok) return c.json({ errors: built.errors }, 400);
    return write(c, stripStamp(built.record), null);
  });

  // Edit: a revision with the full new content. People already on the item
  // stay allowed, so an expense of someone who left can still be fixed.
  app.put('/api/groups/:group/items', async (c) => {
    const input = await body(c);
    const item = await findItem(c, input.uri);
    if (!item) return c.json({ error: 'NotFound' }, 404);
    if (item.deleted) return c.json({ error: 'Deleted', message: 'Deleted items cannot be edited' }, 409);
    const already = involved([item]);
    let content;
    // An edit keeps the item's payer unless it names another; the editor
    // is not the payer by default.
    if (item.kind === 'expense') {
      const draft = expenseDraft(input);
      markDraftSensitive(draft);
      draft.paidBy ||= (item.current as { paidBy: string }).paidBy;
      if (!validSplit(draft.split)) return c.json({ errors: [{ field: 'split', code: 'InvalidSplit', message: 'Invalid split' }] }, 400);
      const built = buildExpense(draft, await author(c, already));
      if (!built.ok) return c.json({ errors: built.errors }, 400);
      content = stripStamp(built.record);
    } else {
      const draft = paymentDraft(input);
      markPaymentSensitive(draft);
      draft.from ||= (item.current as { from: string }).from;
      const built = buildPayment(draft, await author(c, already));
      if (!built.ok) return c.json({ errors: built.errors }, 400);
      content = stripStamp(built.record);
    }
    // Saving without a change writes nothing: no revision, no history entry.
    if (isDeepStrictEqual(content, stripStamp(item.current as object))) return c.json({ uri: item.uri, cid: item.cid }, 200);
    return write(c, {
      $type: 'at.afterm.revision',
      subject: { uri: item.uri, cid: item.cid } as never,
      action: 'update',
      record: content
    }, item.kind === 'expense' ? item.uri : null);
  });

  app.delete('/api/groups/:group/items', async (c) => {
    const item = await findItem(c, (await body(c)).uri);
    if (!item) return c.json({ error: 'NotFound' }, 404);
    if (item.deleted) return c.json({ error: 'Deleted' }, 409);
    return write(c, { $type: 'at.afterm.revision', subject: { uri: item.uri, cid: item.cid } as never, action: 'delete' }, item.kind === 'expense' ? item.uri : null);
  });

  // Confirm an expense into the person's own history, as the version they saw.
  app.post('/api/groups/:group/items/confirm', async (c) => {
    const user = c.get('user');
    const input = await body(c);
    const personal = await auth.personalAgent(user);
    if (!personal) return c.json({ error: 'AuthRequired' }, 401);
    const item = await findItem(c, input.uri);
    if (!item || item.kind !== 'expense') return c.json({ error: 'NotFound' }, 404);
    if (input.cid !== item.versionCid) return c.json({ error: 'Changed', message: 'The expense changed since you saw it' }, 409);
    const row = history.rowOf(item.uri, user as Did);
    if (pendingStatus(item, user as Did, row) === null && !row) {
      return c.json({ error: 'NotAParticipant', message: 'You are not in this expense' }, 403);
    }
    const session = c.get('session');
    await history.record({ agent: personal, user }, await storage.groupInfo(session), item);
    return c.json({ ok: true });
  });

  // Expenses from before personal history: the page calls this in a loop, 10 rows a time, while it is open.
  app.get('/api/history/past', async (c) => {
    const user = c.get('user');
    if (!(await auth.personalAgent(user))) return c.json({ error: 'AuthRequired' }, 401);
    return c.json({ remaining: history.countNotInHistory(user) });
  });

  app.post('/api/history/past', async (c) => {
    const user = c.get('user');
    const personal = await auth.personalAgent(user);
    if (!personal) return c.json({ error: 'AuthRequired' }, 401);
    const connected: string[] = [];
    const sessions = new Map<string, GroupSession>();
    for (const group of await auth.groupsOf(user)) {
      const agent = await auth.groupAgent(user, group);
      if (!agent) continue;
      const session = { agent, group, user };
      // A kept session after leaving the group would fail every batch.
      if (!(await storage.membership(session).catch(() => null))) continue;
      sessions.set(group, session);
      connected.push(group);
    }
    const { written, processed, failed, error } = await history.backfill({ agent: personal, user }, connected, async (group) => {
      const s = sessions.get(group)!;
      return { info: await storage.groupInfo(s), items: resolveLedger(await ledger.list(s)) };
    });
    const remaining = history.countNotInHistory(user);
    if (error) {
      reportError('history.backfill-stopped', error, { user, written, remaining }, 'warn');
      return c.json({ error: 'UpstreamFailure', written, processed, failed, remaining }, 502);
    }
    log.info('history.backfill', { user, written, failed, remaining });
    return c.json({ written, processed, failed, remaining });
  });

  app.get('/api/groups/:group/history', async (c) => {
    const item = await findItem(c, c.req.query('uri'));
    if (!item) return c.json({ error: 'NotFound' }, 404);
    return c.json({ item });
  });

  app.get('/api/groups/:group/balances', async (c) => {
    const { balances, transfers } = await expenses.view(c.get('session'));
    return c.json({ balances, transfers });
  });

  return app;
}

export type { Did };
