import {
  type Did,
  type ExpenseDraft,
  type LedgerItem,
  type PaymentDraft,
  buildExpense,
  buildPayment,
  computeBalances,
  pendingStatus,
  resolveLedger,
  settle,
  splitMembers
} from '@aftermath/shared';
import { randomBytes } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { SESSION_COOKIE, SESSION_TTL_MS, signSession, verifySession } from '../auth/cookie.ts';
import { type AuthService, SignupUnsupported } from '../auth/oauth.ts';
import { type OAuthDeps, oauthRoutes } from '../oauth/routes.ts';
import type { AvatarLookup } from '../profiles.ts';
import type { HistoryService } from '../history/service.ts';
import { StorageError } from '../storage/errors.ts';
import type { LedgerStore } from '../storage/ledger.ts';
import { isLanguage } from '../storage/preferences.ts';
import type {
  GroupInfo,
  GroupSession,
  GroupStorage,
  LedgerWrite,
  Member,
  PersonalSession,
  PreferenceStorage
} from '../storage/types.ts';

export type AppConfig = { cookieSecret: string; webUrl: string; publicUrl: string };
type Deps = {
  auth: AuthService;
  storage: GroupStorage & { forget?(group: string, user: string): void };
  ledger: LedgerStore;
  history: HistoryService;
  preferences: PreferenceStorage;
  config: AppConfig;
  /** Profile pictures by DID; none when left out. */
  avatars?: AvatarLookup;
  /** How long boot waits for the saved language before going on without it. */
  preferencesTimeoutMs?: number;
  /** How long a ledger write waits for the writer's history entry before answering; the entry still finishes. */
  historyTimeoutMs?: number;
  /** The authorization server for MCP clients; left out, its routes don't exist. */
  oauth?: OAuthDeps;
};
const LOGIN_COOKIE = 'afterm_login';
const RETURN_COOKIE = 'afterm_return';
/** Where sign-in may send someone back to: only the assistant approval page. */
const RETURN_TO = /^\/authorize\?request=[A-Za-z0-9_-]{1,64}$/;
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

const validSplit = (split: any) =>
  (split?.$type === 'at.afterm.expense#equal' && Array.isArray(split.participants)) ||
  ((split?.$type === 'at.afterm.expense#percent' || split?.$type === 'at.afterm.expense#absolute') &&
    Array.isArray(split.shares) &&
    split.shares.every((s: any) => s && typeof s === 'object'));

const stripStamp = <T extends { createdBy?: unknown; createdAt?: unknown }>({ createdBy, createdAt, ...rest }: T) => rest;

export function createApp({
  auth,
  storage,
  ledger,
  history,
  preferences,
  config,
  avatars = async () => ({}),
  preferencesTimeoutMs = 1500,
  historyTimeoutMs = 3000,
  oauth
}: Deps) {
  const app = new Hono<Env>();
  const secure = config.publicUrl.startsWith('https:');

  app.onError((err, c) => {
    if (err instanceof StorageError) {
      console.warn(`${c.req.method} ${c.req.path}: ${err.status} ${err.error}: ${err.message}`);
      const status = (err.status >= 400 && err.status < 600 ? err.status : 502) as ContentfulStatusCode;
      return c.json({ error: err.error, message: err.message }, status);
    }
    console.error(err);
    return c.json({ error: 'InternalError', message: 'Something went wrong' }, 500);
  });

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
    try {
      const { group, created } = await auth.finishGroup(user, new URL(c.req.url).searchParams);
      // Setup is idempotent: run it for a new group, and again whenever an
      // admin connects, so a group whose first setup failed can recover.
      if (created) ledger.markNew(group);
      const agent = await auth.groupAgent(user, group);
      if (agent) {
        const session = { agent, group, user };
        if (created || (await storage.membership(session))?.roles.includes('admin')) {
          await storage.setupGroup(session);
        }
      }
      return c.redirect(`${config.webUrl}/groups/${encodeURIComponent(group)}`);
    } catch (e) {
      console.error(e);
      return c.redirect(`${config.webUrl}/?error=group`);
    }
  });

  // Everything below needs a signed-in user.
  app.use('/api/*', async (c, next) => {
    if (c.req.path === '/api/login' || c.req.path === '/api/signup') return next();
    const user = await signedInUser(c);
    if (!user) return c.json({ error: 'AuthRequired' }, 401);
    c.set('user', user);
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
    const [handle, language, avatar] = await Promise.all([
      auth.handleOf(did),
      personal ? savedLanguage({ agent: personal, user: did }) : null,
      avatars([did]).then((a) => a[did])
    ]);
    return c.json({ did, handle, language, ...(avatar ? { avatar } : {}) });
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
    const groups = [];
    for (const did of new Set([...listed.map((g) => g.did), ...sessions])) {
      const agent = sessions.has(did) ? await auth.groupAgent(user, did) : null;
      const info = agent
        ? await storage.groupInfo({ agent, group: did, user }).catch(() => listed.find((g) => g.did === did) ?? { did })
        : (listed.find((g) => g.did === did) ?? { did });
      groups.push({ ...info, connected: Boolean(agent) });
    }
    return c.json({ groups });
  });

  app.get('/api/host', async (c) => c.json({ handleDomain: await storage.handleDomain() }));

  // The person founds the group on the host through their own PDS, then signs
  // the app in as it: the callback sets it up as for any new group.
  app.post('/api/groups', async (c) => {
    const user = c.get('user');
    const { name, handle } = await body(c);
    if (!isGroupName(name)) return c.json({ error: 'InvalidName', message: 'Give the group a name of up to 64 characters' }, 400);
    if (!isLabel(handle)) {
      return c.json({ error: 'InvalidHandle', message: 'Use lowercase letters, digits and hyphens' }, 400);
    }
    const personal = await auth.personalAgent(user);
    if (!personal) return c.json({ error: 'AuthRequired' }, 401);
    const { did } = await storage.createGroup({ agent: personal, user }, { name: name.trim(), label: handle });
    ledger.markNew(did);
    return c.json({ group: did, url: await auth.createdGroupUrl(user, did) });
  });

  app.post('/api/groups/:group/connect', async (c) =>
    c.json({ url: await auth.connectGroupUrl(c.get('user'), c.req.param('group')) })
  );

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

  app.post('/api/leave/:group', async (c) => {
    const user = c.get('user');
    const agent = await auth.personalAgent(user);
    if (!agent) return c.json({ error: 'AuthRequired' }, 401);
    const group = c.req.param('group');
    await storage.leaveGroup({ agent, user }, group);
    storage.forget?.(group, user);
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
    const user = c.get('user');
    const group = c.req.param('group')!;
    if (!isDid(group)) return c.json({ error: 'InvalidRequest' }, 400);
    const agent = await auth.groupAgent(user, group);
    if (!agent) return c.json({ error: 'NotConnected', message: 'Connect this group first' }, 403);
    const session = { agent, group, user };
    const membership = await storage.membership(session);
    if (!membership) return c.json({ error: 'NotAMember' }, 403);
    c.set('session', session);
    c.set('member', membership);
    await next();
  }

  const memberDids = async (s: GroupSession) => (await storage.members(s)).map((m) => m.did);

  async function ledgerView(s: GroupSession) {
    const items = resolveLedger(await ledger.list(s));
    const balances = computeBalances(items);
    return { items, balances, transfers: settle(balances) };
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

  app.get('/api/groups/:group', async (c) => {
    const s = c.get('session');
    const me = c.get('member');
    const [info, members, view] = await Promise.all([storage.groupInfo(s), storage.members(s), ledgerView(s)]);
    const dids = new Set([...members.map((m) => m.did), ...involved(view.items)]);
    const people: Record<string, string | null> = {};
    const [pictures] = await Promise.all([
      avatars([...dids]),
      ...[...dids].map(async (d) => (people[d] = (await auth.handleOf(d)) ?? null))
    ]);
    return c.json({
      group: info,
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
        const agent = await auth.groupAgent(user, group);
        if (!agent) return null;
        const s = { agent, group, user };
        try {
          if (!(await storage.membership(s))) return null;
          const [info, members, { items, balances }] = await Promise.all([
            storage.groupInfo(s),
            storage.members(s),
            ledgerView(s)
          ]);
          const balance: Record<string, number> = {};
          for (const [currency, book] of Object.entries(balances)) if (book[user]) balance[currency] = book[user];
          const spent: Record<string, number> = {};
          for (const item of items) {
            if (item.deleted || item.kind !== 'expense' || item.createdAt < since) continue;
            const e = item.current as { amount: number; currency: string };
            spent[e.currency] = (spent[e.currency] ?? 0) + e.amount;
          }
          return { ...info, members: members.length, balance, spent, pending: history.pendingCount(group, items, user as Did) };
        } catch (err) {
          console.warn(`summary of ${group}: ${(err as Error).message}`);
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

  // Payer or split member of this version or any earlier one; writing a revision doesn't count.
  function tookPart(item: LedgerItem, user: string): boolean {
    return item.history.some((step) => {
      const r: any = step.record;
      return r?.$type === 'at.afterm.expense' && [r.paidBy, ...splitMembers(r.split)].includes(user);
    });
  }

  // After a ledger write: the writer's own history entry, when they take part.
  // The ledger answer never depends on it.
  async function recordHistory(c: Context<Env>, uri: string) {
    const user = c.get('user');
    try {
      const agent = await auth.personalAgent(user);
      if (!agent) return;
      const item = await findItem(c, uri);
      if (!item || item.kind !== 'expense' || !tookPart(item, user)) return;
      const session = c.get('session');
      await history.record({ agent, user }, await storage.groupInfo(session), item);
    } catch (e) {
      console.warn(`history write for ${user} failed: ${(e as Error).message}`);
    }
  }

  // A slow PDS never holds up the ledger answer: past the timeout the entry finishes in the background.
  async function boundedHistory(c: Context<Env>, uri: string) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = await Promise.race([
      recordHistory(c, uri).then(() => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(resolve, historyTimeoutMs, false);
      })
    ]);
    clearTimeout(timer);
    if (!done) console.warn(`history write for ${c.get('user')} still running after ${historyTimeoutMs}ms`);
  }

  // `itemUri` null: not an expense, so no history.
  const write = async (c: Context<Env>, record: LedgerWrite, itemUri?: string | null) => {
    const out = await ledger.write(c.get('session'), record);
    if (itemUri !== null) await boundedHistory(c, itemUri ?? out.uri);
    return c.json(out, 201);
  };
  const author = async (c: Context<Env>, extra: Iterable<string> = []) => ({
    createdBy: c.get('user'),
    createdAt: new Date().toISOString(),
    members: [...new Set([...(await memberDids(c.get('session'))), ...extra])]
  });

  app.post('/api/groups/:group/expenses', async (c) => {
    const draft = expenseDraft(await body(c));
    if (!validSplit(draft.split)) return c.json({ errors: [{ field: 'split', code: 'InvalidSplit', message: 'Invalid split' }] }, 400);
    const built = buildExpense(draft, await author(c));
    if (!built.ok) return c.json({ errors: built.errors }, 400);
    return write(c, stripStamp(built.record));
  });

  app.post('/api/groups/:group/payments', async (c) => {
    const built = buildPayment(paymentDraft(await body(c)), await author(c));
    if (!built.ok) return c.json({ errors: built.errors }, 400);
    return write(c, stripStamp(built.record), null);
  });

  async function findItem(c: Context<Env>, uri: unknown) {
    const { items } = await ledgerView(c.get('session'));
    return typeof uri === 'string' ? items.find((i) => i.uri === uri) : undefined;
  }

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
      draft.paidBy ||= (item.current as { paidBy: string }).paidBy;
      if (!validSplit(draft.split)) return c.json({ errors: [{ field: 'split', code: 'InvalidSplit', message: 'Invalid split' }] }, 400);
      const built = buildExpense(draft, await author(c, already));
      if (!built.ok) return c.json({ errors: built.errors }, 400);
      content = stripStamp(built.record);
    } else {
      const draft = paymentDraft(input);
      draft.from ||= (item.current as { from: string }).from;
      const built = buildPayment(draft, await author(c, already));
      if (!built.ok) return c.json({ errors: built.errors }, 400);
      content = stripStamp(built.record);
    }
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
      console.warn(`past history for ${user} stopped: wrote ${written}, ${remaining} left: ${(error as Error).message}`);
      return c.json({ error: 'UpstreamFailure', written, processed, failed, remaining }, 502);
    }
    console.log(`past history for ${user}: wrote ${written}, ${failed} refused, ${remaining} left`);
    return c.json({ written, processed, failed, remaining });
  });

  app.get('/api/groups/:group/history', async (c) => {
    const item = await findItem(c, c.req.query('uri'));
    if (!item) return c.json({ error: 'NotFound' }, 404);
    return c.json({ item });
  });

  app.get('/api/groups/:group/balances', async (c) => {
    const { balances, transfers } = await ledgerView(c.get('session'));
    return c.json({ balances, transfers });
  });

  return app;
}

export type { Did };
