import { NodeOAuthClient } from '@atproto/oauth-client-node';
import { describe, expect, it, vi } from 'vitest';
import type { Config } from '../config.ts';
import { Auth, SignupUnsupported } from './oauth.ts';
import { MemoryStore } from './store.ts';

const config: Config = {
  publicUrl: 'http://127.0.0.1:3000',
  webUrl: 'http://127.0.0.1:5173',
  groupHostUrl: 'http://localhost:2600',
  plcDirectoryUrl: 'http://localhost:2582',
  cookieSecret: 'x'.repeat(32),
  dataDir: '.data',
  groupNamespace: 'org.atgrp',
  port: 3000,
  host: '127.0.0.1'
};

describe('Auth identity fetch', () => {
  it('carries identity lookups only, never the session fetch', async () => {
    const urls: string[] = [];
    const identityFetch = (async (input: RequestInfo | URL) => {
      urls.push(String(input instanceof Request ? input.url : input));
      return new Response('{}', { status: 404 });
    }) as typeof fetch;
    const auth = await Auth.create(config, { state: new MemoryStore(), sessions: new MemoryStore() }, identityFetch);
    await auth.resolveIdentity('did:plc:abcdefghijklmnopqrstuvwx').catch(() => {});
    expect(urls).toEqual(['http://localhost:2582/did%3Aplc%3Aabcdefghijklmnopqrstuvwx']);
    const personal = (auth as any).personal as NodeOAuthClient;
    expect(personal.fetch).toBe(globalThis.fetch);
  });
});

describe('Auth oauth fetch', () => {
  it('carries the traffic of the personal and the group clients', async () => {
    const urls: string[] = [];
    const guarded = (async (input: RequestInfo | URL) => {
      urls.push(String(input instanceof Request ? input.url : input));
      return new Response('{}', { status: 500 });
    }) as typeof fetch;
    const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unguarded request'));
    const auth = await Auth.create(config, { state: new MemoryStore(), sessions: new MemoryStore() }, undefined, guarded);
    await auth.signupUrl('http://pds.test', 'nonce').catch(() => {});
    expect(urls).toContain('http://pds.test/.well-known/oauth-protected-resource');
    urls.length = 0;
    await auth.connectGroupUrl('did:plc:abcdefghijklmnopqrstuvwx', 'http://host.test').catch(() => {});
    expect(urls).toContain('http://host.test/.well-known/oauth-protected-resource');
    expect(network).not.toHaveBeenCalled();
    network.mockRestore();
  });
});

describe('Auth group sign-in state', () => {
  const user = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
  const group = 'did:plc:gggggggggggggggggggggggg';

  it('carries the group and the setup to the host and back', async () => {
    const auth = await Auth.create(config, { state: new MemoryStore(), sessions: new MemoryStore() });
    const { client, approvers } = (auth as any).groupClient(user) as {
      client: NodeOAuthClient;
      approvers: Map<string, string>;
    };
    approvers.set(group, user);
    let state: string | undefined;
    vi.spyOn(client, 'authorize').mockImplementation(async (_group, options) => {
      state = options?.state;
      return new URL('https://host.test/authorize');
    });
    vi.spyOn(client, 'callback').mockImplementation(async () => ({ session: { did: group }, state: state ?? null }) as any);
    const finish = () => auth.finishGroup(user, new URLSearchParams());

    await auth.createdGroupUrl(user, group);
    expect(JSON.parse(state!)).toEqual({ kind: 'create', user, group });
    expect(await finish()).toEqual({ group, created: true });

    await auth.connectGroupUrl(user, group, { setup: true });
    expect(JSON.parse(state!)).toEqual({ kind: 'connect', user, group, setup: true });
    expect(await finish()).toEqual({ group, created: false, setup: true });

    await auth.connectGroupUrl(user, group);
    expect(await finish()).toEqual({ group, created: false });
  });

  describe('when the host signs in to another group', () => {
    const other = 'did:plc:oooooooooooooooooooooooo';
    const back = async (kind: 'create' | 'connect', { had = false, approver = user, asked = group } = {}) => {
      const sessions = new MemoryStore<any>();
      if (had) await sessions.set(`group:${user}:${other}`, {});
      const auth = await Auth.create(config, { state: new MemoryStore(), sessions });
      const { client, approvers } = (auth as any).groupClient(user);
      const signOut = vi.fn(async () => {});
      vi.spyOn(client, 'callback').mockImplementation(async () => {
        approvers.set(other, approver);
        return { session: { did: other, signOut }, state: JSON.stringify({ kind, user, group: asked }) };
      });
      return { finish: auth.finishGroup(user, new URLSearchParams()), signOut, auth };
    };

    it.each(['create', 'connect'] as const)('signs out and fails: %s', async (kind) => {
      const { finish, signOut } = await back(kind);
      await expect(finish).rejects.toThrow('another group');
      expect(signOut).toHaveBeenCalledOnce();
    });

    it.each(['create', 'connect'] as const)('fails but keeps a group that was already connected: %s', async (kind) => {
      const { finish, signOut } = await back(kind, { had: true });
      await expect(finish).rejects.toThrow('another group');
      expect(signOut).not.toHaveBeenCalled();
    });

    it('never keeps a session someone else approved', async () => {
      const { finish, signOut } = await back('connect', { had: true, approver: 'did:plc:mallory' });
      await expect(finish).rejects.toThrow('another account');
      expect(signOut).toHaveBeenCalledOnce();
    });

    it('names the group that was asked for, for the routes', async () => {
      const { finish, auth } = await back('connect');
      const e = await finish.catch((err) => err);
      expect(auth.failedGroup(e, user)).toEqual({ group, isNew: false });
      const second = await back('create', { approver: 'did:plc:mallory' });
      const created = await second.finish.catch((err) => err);
      expect(auth.failedGroup(created, user)).toEqual({ group, isNew: true });
      expect(auth.failedGroup(created, 'did:plc:someoneelse')).toBeNull();
      expect(auth.failedGroup(new Error('other'), user)).toBeNull();
    });

    it('takes the group a handle leads to', async () => {
      const { finish } = await back('connect', { asked: 'trip.groups.test' });
      expect(await finish).toEqual({ group: other, created: false });
    });
  });
});

describe('Auth resolveIdentity', () => {
  const did = 'did:plc:abcdefghijklmnopqrstuvwx';
  const withService = async (service: object) => {
    const doc = { '@context': ['https://www.w3.org/ns/did/v1'], id: did, alsoKnownAs: [], service: [service] };
    const identityFetch = (async () => Response.json(doc)) as unknown as typeof fetch;
    return Auth.create(config, { state: new MemoryStore(), sessions: new MemoryStore() }, identityFetch);
  };

  it('takes the PDS from an AtprotoPersonalDataServer service with an http(s) endpoint', async () => {
    const auth = await withService({ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.test' });
    expect(await auth.resolveIdentity(did)).toEqual({ did, pds: 'https://pds.test' });
  });

  it.each([
    ['another service type', { id: '#atproto_pds', type: 'AtprotoLabeler', serviceEndpoint: 'https://pds.test' }],
    ['a non-http endpoint', { id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'ftp://pds.test' }],
    ['an endpoint that is no URL', { id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'pds.test' }]
  ])('treats %s as unresolved', async (_, service) => {
    const auth = await withService(service);
    await expect(auth.resolveIdentity(did)).rejects.toThrow();
  });
});

describe('Auth', () => {
  it('builds a loopback client in local development with both callbacks and all scopes', async () => {
    const auth = await Auth.create(config, { state: new MemoryStore(), sessions: new MemoryStore() });
    const meta = auth.clientMetadata as { client_id: string; redirect_uris: string[]; scope: string };
    expect(meta.client_id).toMatch(/^http:\/\/localhost/);
    expect(meta.redirect_uris).toEqual([
      'http://127.0.0.1:3000/oauth/callback',
      'http://127.0.0.1:3000/oauth/group-callback'
    ]);
    expect(meta.scope).toContain('rpc:org.atgrp.requestJoin?aud=*');
    expect(meta.scope).toContain('space:at.afterm.ledger?skey=self&action=read');
  });

  it('lists only the groups a user holds a session for', async () => {
    const sessions = new MemoryStore<any>();
    await sessions.set('group:did:plc:alice:did:plc:g1', {});
    await sessions.set('group:did:plc:bob:did:plc:g2', {});
    await sessions.set('personal:did:plc:alice', {});
    const auth = await Auth.create(config, { state: new MemoryStore(), sessions });
    expect(await auth.groupsOf('did:plc:alice')).toEqual(['did:plc:g1']);
  });

  it('keeps group sessions on logout, so signing back in needs no reconnecting', async () => {
    const sessions = new MemoryStore<any>();
    await sessions.set('group:did:plc:alice:did:plc:g1', {});
    const auth = await Auth.create(config, { state: new MemoryStore(), sessions });
    const revoke = vi.spyOn(NodeOAuthClient.prototype, 'revoke').mockResolvedValue();
    await auth.logout('did:plc:alice');
    expect(revoke.mock.calls).toEqual([['did:plc:alice']]);
    revoke.mockRestore();
  });

  it('is signed in while the personal session lasts, and not after logout even if revoking fails', async () => {
    const sessions = new MemoryStore<any>();
    await sessions.set('personal:did:plc:alice', {});
    const auth = await Auth.create(config, { state: new MemoryStore(), sessions });
    expect(await auth.signedIn('did:plc:alice')).toBe(true);
    expect(await auth.signedIn('did:plc:bob')).toBe(false);
    const revoke = vi.spyOn(NodeOAuthClient.prototype, 'revoke').mockRejectedValue(new Error('offline'));
    await auth.logout('did:plc:alice');
    revoke.mockRestore();
    expect(await auth.signedIn('did:plc:alice')).toBe(false);
  });
});

describe('sign-up', () => {
  const metadata = (prompts?: string[]) => ({
    issuer: 'https://pds.test',
    authorization_endpoint: 'https://pds.test/oauth/authorize',
    ...(prompts ? { prompt_values_supported: prompts } : {})
  });
  const setup = async (prompts?: string[]) => {
    const auth = await Auth.create(config, { state: new MemoryStore(), sessions: new MemoryStore() });
    const resolve = vi.spyOn((auth as any).personal.oauthResolver, 'resolveFromService').mockResolvedValue({
      metadata: metadata(prompts)
    } as never);
    const authorize = vi
      .spyOn((auth as any).personal, 'authorize')
      .mockResolvedValue(new URL('https://pds.test/oauth/authorize?request_uri=x'));
    return { auth, resolve, authorize };
  };

  it('opens the provider account creation with prompt=create, taking a bare host name', async () => {
    const { auth, resolve, authorize } = await setup(['login', 'create']);
    expect(await auth.signupUrl('pds.test', 'n')).toBe('https://pds.test/oauth/authorize?request_uri=x');
    expect(resolve.mock.calls[0]![0]).toBe('https://pds.test');
    expect(authorize.mock.calls[0]![0]).toBe('https://pds.test');
    expect(authorize.mock.calls[0]![1]).toMatchObject({ prompt: 'create' });
  });

  it('refuses a provider that does not offer account creation', async () => {
    const { auth, authorize } = await setup(['login']);
    await expect(auth.signupUrl('https://pds.test', 'n')).rejects.toBeInstanceOf(SignupUnsupported);
    expect(authorize).not.toHaveBeenCalled();
  });

  it('refuses what is not an http(s) origin', async () => {
    const { auth, resolve } = await setup(['create']);
    await expect(auth.signupUrl('javascript:alert(1)', 'n')).rejects.toThrow();
    await expect(auth.signupUrl('https://pds.test/some/path', 'n')).rejects.toThrow();
    expect(resolve).not.toHaveBeenCalled();
  });
});

describe('group scope', () => {
  it('only reads the old ledger space, never writes or creates it', async () => {
    const { groupScope } = await import('./scopes.ts');
    const { namesFor } = await import('../storage/names.ts');
    const ledger = groupScope(namesFor('org.atgrp'))
      .split(' ')
      .filter((s) => s.startsWith('space:at.afterm.ledger'));
    expect(ledger).toEqual(['space:at.afterm.ledger?skey=self&action=read']);
  });

  it('names skey=self on every ledger permission, so the host shows them as one space', async () => {
    const { groupScope } = await import('./scopes.ts');
    const { namesFor } = await import('../storage/names.ts');
    const ledger = groupScope(namesFor('org.atgrp'))
      .split(' ')
      .filter((s) => s.startsWith('space:at.afterm.ledger'));
    expect(ledger.length).toBeGreaterThan(0);
    for (const s of ledger) expect(new URLSearchParams(s.split('?')[1]).get('skey')).toBe('self');
  });
});

describe('personal scope', () => {
  it('lets the person found a group on the host through their PDS', async () => {
    const { personalScope } = await import('./scopes.ts');
    const { namesFor } = await import('../storage/names.ts');
    expect(personalScope(namesFor('org.atgrp')).split(' ')).toContain('rpc:org.atgrp.internal.createGroup?aud=*');
  });

  it('lets the person save their preferences in their own repo', async () => {
    const { personalScope } = await import('./scopes.ts');
    const { namesFor } = await import('../storage/names.ts');
    expect(personalScope(namesFor('org.atgrp')).split(' ')).toContain(
      'repo:at.afterm.preferences?action=create&action=update'
    );
  });

  it('asks for no confirmation scope', async () => {
    const { personalScope } = await import('./scopes.ts');
    const { namesFor } = await import('../storage/names.ts');
    expect(personalScope(namesFor('org.atgrp'))).not.toContain('confirmation');
  });

  it('lets the person keep their history in a personal space on their PDS', async () => {
    const { personalScope } = await import('./scopes.ts');
    const { namesFor } = await import('../storage/names.ts');
    expect(personalScope(namesFor('org.atgrp')).split(' ')).toContain(
      'space:at.afterm.history?action=read&action=create&action=update&manage=create&collection=at.afterm.historyEntry'
    );
  });
});
