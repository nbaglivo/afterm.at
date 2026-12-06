import { NodeOAuthClient } from '@atproto/oauth-client-node';
import { describe, expect, it, vi } from 'vitest';
import type { Config } from '../config.ts';
import { Auth } from './oauth.ts';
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
    expect(meta.scope).toContain(
      'space:at.afterm.ledger?skey=self&collection=at.afterm.expense&collection=at.afterm.payment&collection=at.afterm.revision&action=create'
    );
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

describe('group scope', () => {
  it('asks for exactly the skey=self ledger write the policy grants', async () => {
    const { groupScope, ledgerWritePermission } = await import('./scopes.ts');
    const { namesFor } = await import('../storage/names.ts');
    expect(groupScope(namesFor('org.atgrp')).split(' ')).toContain(ledgerWritePermission);
  });

  it('names skey=self on every ledger permission, so the host shows them as one space', async () => {
    const { groupScope } = await import('./scopes.ts');
    const { namesFor } = await import('../storage/names.ts');
    const ledger = groupScope(namesFor('org.atgrp'))
      .split(' ')
      .filter((s) => s.startsWith('space:at.afterm.ledger'));
    expect(ledger.length).toBeGreaterThan(1);
    for (const s of ledger) expect(new URLSearchParams(s.split('?')[1]).get('skey')).toBe('self');
  });
});

describe('personal scope', () => {
  it('lets the person found a group on the host through their PDS', async () => {
    const { personalScope } = await import('./scopes.ts');
    const { namesFor } = await import('../storage/names.ts');
    expect(personalScope(namesFor('org.atgrp')).split(' ')).toContain('rpc:org.atgrp.internal.createGroup?aud=*');
  });
});
