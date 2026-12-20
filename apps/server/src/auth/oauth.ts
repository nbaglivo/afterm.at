import { JoseKey } from '@atproto/jwk-jose';
import {
  NodeOAuthClient,
  OAuthCallbackError,
  type NodeOAuthClientOptions,
  type NodeSavedSession,
  type NodeSavedState,
  buildAtprotoLoopbackClientMetadata,
  requestLocalLock
} from '@atproto/oauth-client-node';
import type { Config } from '../config.ts';
import type { Identity } from '../groups/finder.ts';
import { identityResolverFor } from './identity.ts';
import { type Names, namesFor } from '../storage/names.ts';
import type { Agent } from '../storage/types.ts';
import { groupScope, personalScope } from './scopes.ts';
import { type AppState, type From, checkApprover, decodeState, encodeState } from './state.ts';
import { type Store, prefixed } from './store.ts';

export type Stores = { state: Store<NodeSavedState>; sessions: Store<NodeSavedSession> };

export const CALLBACK_PATH = '/oauth/callback';
export const GROUP_CALLBACK_PATH = '/oauth/group-callback';

/** The provider does not advertise `prompt=create`, so it can't open account creation for an app. */
export class SignupUnsupported extends Error {
  constructor(provider: string) {
    super(`${provider} does not take sign-ups from apps`);
  }
}

/** A provider's origin, from a bare host name or a URL with no path. */
function providerOrigin(provider: string, allowHttp: boolean) {
  const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(provider) ? provider : `https://${provider}`);
  const schemes = allowHttp ? ['https:', 'http:'] : ['https:'];
  if (!schemes.includes(url.protocol) || url.pathname !== '/' || url.search || url.hash || url.username) {
    throw new TypeError('Not a provider address');
  }
  return url.origin;
}

/** What routes need from auth; faked in route tests. */
export interface AuthService {
  readonly clientMetadata: object;
  readonly jwks: object;
  /** `nonce` is also kept in a cookie of the browser that starts the login. */
  loginUrl(handle: string, nonce: string): Promise<string>;
  /**
   * Opens account creation at `provider` (an AT Protocol PDS or entryway);
   * it returns to the login callback signed in. Throws SignupUnsupported.
   */
  signupUrl(provider: string, nonce: string): Promise<string>;
  /** Signs the app in as a group the user just founded: its callback reports it as created. */
  createdGroupUrl(user: string, group: string, from?: From): Promise<string>;
  /** `setup` is for a new group whose first sign-in was not finished. */
  connectGroupUrl(user: string, group: string, opts?: { from?: From; setup?: boolean }): Promise<string>;
  /** Fails unless the callback's state carries `nonce`, the browser's cookie. */
  finishLogin(params: URLSearchParams, nonce: string | undefined): Promise<string>;
  /** Fails when the host signed in to another group than the one asked for. */
  finishGroup(
    user: string,
    params: URLSearchParams
  ): Promise<{ group: string; created: boolean; from?: From; setup?: true }>;
  /** Revokes and forgets the user's session for a group they turned out not to belong to. */
  dropGroup(user: string, group: string): Promise<void>;
  /** The state a failed group callback started with, when it can be read. */
  failedGroupState(e: unknown): AppState | null;
  personalAgent(user: string): Promise<Agent | null>;
  groupAgent(user: string, group: string): Promise<Agent | null>;
  groupsOf(user: string): Promise<string[]>;
  /** Whether the user holds a personal session: the cookie alone isn't enough after a logout. */
  signedIn(user: string): Promise<boolean>;
  logout(user: string): Promise<void>;
  resolveHandle(handle: string): Promise<string>;
  handleOf(did: string): Promise<string | undefined>;
  /** The DID, handle and PDS of an account, from a handle or DID; rejects when it does not resolve. */
  resolveIdentity(id: string): Promise<Identity>;
}

/**
 * Per-user sessions only: a personal session with the user's PDS, and one
 * group session per group with the group host, each approved by that user.
 */
export class Auth implements AuthService {
  readonly names: Names;
  private readonly personal: NodeOAuthClient;
  private readonly groupClients = new Map<string, { client: NodeOAuthClient; approvers: Map<string, string> }>();

  private readonly config: Config;
  private readonly stores: Stores;
  private readonly options: Omit<NodeOAuthClientOptions, 'stateStore' | 'sessionStore'>;
  readonly clientMetadata: object;
  readonly jwks: object;

  private constructor(
    config: Config,
    stores: Stores,
    options: Omit<NodeOAuthClientOptions, 'stateStore' | 'sessionStore'>,
    clientMetadata: object,
    jwks: object,
    identityFetch?: typeof globalThis.fetch
  ) {
    this.config = config;
    this.stores = stores;
    this.options = options;
    this.clientMetadata = clientMetadata;
    this.jwks = jwks;
    this.names = namesFor(config.groupNamespace);
    this.personal = new NodeOAuthClient({
      ...options,
      ...(identityFetch
        ? {
            identityResolver: identityResolverFor(identityFetch, {
              plcDirectoryUrl: config.plcDirectoryUrl,
              allowHttp: options.allowHttp ?? false,
              handleResolver: config.handleResolver
            })
          }
        : {}),
      stateStore: stores.state,
      sessionStore: prefixed(stores.sessions, 'personal:')
    });
  }

  /**
   * `identityFetch` carries only the personal client's handle and DID-document
   * lookups; left out, the library's own resolvers are used. `oauthFetch`
   * carries everything else of both clients (see oauth-fetch.ts); left out, it
   * is the default fetch.
   */
  static async create(
    config: Config,
    stores: Stores,
    identityFetch?: typeof globalThis.fetch,
    oauthFetch?: typeof globalThis.fetch
  ): Promise<Auth> {
    const names = namesFor(config.groupNamespace);
    const scope = [...new Set(`${personalScope(names)} ${groupScope(names)}`.split(' '))].join(' ');
    const redirects = [CALLBACK_PATH, GROUP_CALLBACK_PATH].map((p) => `${config.publicUrl}${p}`) as [
      string,
      ...string[]
    ];
    const allowHttp = config.plcDirectoryUrl.startsWith('http:');
    const base = {
      requestLock: requestLocalLock,
      plcDirectoryUrl: config.plcDirectoryUrl,
      allowHttp,
      ...(oauthFetch ? { fetch: oauthFetch } : {}),
      ...(config.handleResolver ? { handleResolver: config.handleResolver } : {})
    };
    if (config.publicUrl.startsWith('https:')) {
      const key = await JoseKey.fromImportable(config.privateKeyJwk!, 'key1');
      const clientMetadata = {
        client_id: `${config.publicUrl}/oauth-client-metadata.json`,
        client_name: 'Afterm.at',
        client_uri: config.webUrl,
        redirect_uris: redirects,
        scope,
        grant_types: ['authorization_code', 'refresh_token'] as ['authorization_code', 'refresh_token'],
        response_types: ['code'] as ['code'],
        application_type: 'web' as const,
        token_endpoint_auth_method: 'private_key_jwt' as const,
        token_endpoint_auth_signing_alg: 'ES256',
        dpop_bound_access_tokens: true,
        jwks_uri: `${config.publicUrl}/jwks.json`
      } satisfies NodeOAuthClientOptions['clientMetadata'];
      const keyset = [key];
      return new Auth(
        config,
        stores,
        { ...base, clientMetadata, keyset },
        clientMetadata,
        { keys: [key.publicJwk] },
        identityFetch
      );
    }
    // Local development: atproto takes only https client ids, except the
    // loopback client `http://localhost`, a public client.
    const clientMetadata = buildAtprotoLoopbackClientMetadata({ scope, redirect_uris: redirects });
    return new Auth(config, stores, { ...base, clientMetadata }, clientMetadata, { keys: [] }, identityFetch);
  }

  // One OAuth client per user for group sessions: the library keys sessions
  // by `sub`, the group's DID, which every member's session shares.
  private groupClient(user: string) {
    let entry = this.groupClients.get(user);
    if (!entry) {
      const approvers = new Map<string, string>();
      const base = this.options.fetch ?? globalThis.fetch;
      const fetch: typeof globalThis.fetch = async (input, init) => {
        const res = await base(input, init);
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.pathname === '/oauth/token' && res.ok) {
          const body = await res.clone().json().catch(() => null);
          if (body?.sub && body?.member) approvers.set(body.sub, body.member);
        }
        return res;
      };
      const client = new NodeOAuthClient({
        ...this.options,
        fetch,
        stateStore: this.stores.state,
        sessionStore: prefixed(this.stores.sessions, `group:${user}:`)
      });
      entry = { client, approvers };
      this.groupClients.set(user, entry);
    }
    return entry;
  }

  private redirect(path: string) {
    return `${this.config.publicUrl}${path}`;
  }

  async loginUrl(handle: string, nonce: string) {
    const url = await this.personal.authorize(handle, {
      scope: personalScope(this.names),
      state: encodeState({ kind: 'login', nonce }),
      redirect_uri: this.redirect(CALLBACK_PATH) as never
    });
    return url.toString();
  }

  async signupUrl(provider: string, nonce: string) {
    const origin = providerOrigin(provider.trim(), this.config.plcDirectoryUrl.startsWith('http:'));
    const { metadata } = await this.personal.oauthResolver.resolveFromService(origin);
    if (!metadata.prompt_values_supported?.includes('create')) throw new SignupUnsupported(origin);
    const url = await this.personal.authorize(origin, {
      prompt: 'create',
      scope: personalScope(this.names),
      state: encodeState({ kind: 'login', nonce }),
      redirect_uri: this.redirect(CALLBACK_PATH) as never
    });
    return url.toString();
  }

  private async groupUrl(user: string, group: string, state: AppState) {
    const url = await this.groupClient(user).client.authorize(group, {
      scope: groupScope(this.names),
      state: encodeState(state),
      redirect_uri: this.redirect(GROUP_CALLBACK_PATH) as never
    });
    return url.toString();
  }

  createdGroupUrl(user: string, group: string, from?: From) {
    return this.groupUrl(user, group, { kind: 'create', user, group, ...(from ? { from } : {}) });
  }

  connectGroupUrl(user: string, group: string, { from, setup }: { from?: From; setup?: boolean } = {}) {
    return this.groupUrl(user, group, {
      kind: 'connect',
      user,
      group,
      ...(from ? { from } : {}),
      ...(setup ? { setup: true } : {})
    });
  }

  async finishLogin(params: URLSearchParams, nonce: string | undefined) {
    const { session, state } = await this.personal.callback(params, {
      redirect_uri: this.redirect(CALLBACK_PATH) as never
    });
    try {
      const app = decodeState(state);
      // A callback link from another browser (login CSRF) has no matching cookie.
      if (app.kind !== 'login' || !nonce || app.nonce !== nonce) throw new Error('Login started elsewhere');
    } catch (e) {
      await session.signOut().catch(() => {});
      throw e;
    }
    return session.did;
  }

  async finishGroup(user: string, params: URLSearchParams) {
    const { client, approvers } = this.groupClient(user);
    const before = await this.groupsOf(user);
    const { session, state } = await client.callback(params, {
      redirect_uri: this.redirect(GROUP_CALLBACK_PATH) as never
    });
    const app = decodeState(state);
    let keep = false;
    try {
      if (app.kind === 'login' || app.user !== user) throw new Error('OAuth state is for another user');
      checkApprover(user, approvers.get(session.did));
      // A sign-in can also start from a handle, which the host's answer gives the DID of.
      if (app.group?.startsWith('did:') && app.group !== session.did) {
        // The callback already replaced a session they had for that other group, so signing out would
        // disconnect it: they keep this one, which they approved too.
        keep = before.includes(session.did);
        throw new Error('The host signed in to another group');
      }
    } catch (e) {
      if (!keep) await session.signOut().catch(() => {});
      throw e;
    }
    return {
      group: session.did,
      created: app.kind === 'create',
      ...(app.from ? { from: app.from } : {}),
      ...(app.kind === 'connect' && app.setup ? { setup: app.setup } : {})
    };
  }

  async dropGroup(user: string, group: string) {
    await this.groupClient(user).client.revoke(group).catch(() => {});
    await prefixed(this.stores.sessions, `group:${user}:`).del(group);
  }

  failedGroupState(e: unknown) {
    if (!(e instanceof OAuthCallbackError) || !e.state) return null;
    try {
      return decodeState(e.state);
    } catch {
      return null;
    }
  }

  async personalAgent(user: string): Promise<Agent | null> {
    try {
      return await this.personal.restore(user);
    } catch {
      return null;
    }
  }

  async groupAgent(user: string, group: string): Promise<Agent | null> {
    try {
      return await this.groupClient(user).client.restore(group);
    } catch {
      return null;
    }
  }

  async groupsOf(user: string) {
    return prefixed(this.stores.sessions, `group:${user}:`).keys();
  }

  async signedIn(user: string) {
    return (await prefixed(this.stores.sessions, 'personal:').get(user)) !== undefined;
  }

  // Ends the personal session only, which turns the cookie away (signedIn).
  // Group sessions stay, keyed by the user's DID, and serve again once that
  // user signs back in: no reconnecting every group on each login.
  async logout(user: string) {
    await this.personal.revoke(user).catch(() => {});
    await prefixed(this.stores.sessions, 'personal:').del(user);
  }

  async resolveHandle(handle: string) {
    const { did } = await this.personal.identityResolver.resolve(handle.replace(/^@/, ''));
    return did;
  }

  async resolveIdentity(id: string): Promise<Identity> {
    const { did, handle, didDoc } = await this.personal.identityResolver.resolve(id.replace(/^@/, ''));
    const endpoint = didDoc.service?.find(
      (s) => (s.id === '#atproto_pds' || s.id === `${did}#atproto_pds`) && s.type === 'AtprotoPersonalDataServer'
    )?.serviceEndpoint;
    if (typeof endpoint !== 'string' || !isHttpUrl(endpoint)) throw new Error('The account names no PDS');
    return { did, ...(handle && handle !== 'handle.invalid' ? { handle } : {}), pds: endpoint };
  }

  async handleOf(did: string) {
    try {
      const { handle } = await this.personal.identityResolver.resolve(did);
      return handle === 'handle.invalid' ? undefined : handle;
    } catch {
      return undefined;
    }
  }
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}
