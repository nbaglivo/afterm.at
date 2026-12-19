import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../storage/ledger-db.ts';
import { type OAuthClient, OAuthStore } from './store.ts';

const alice = 'did:plc:alice';
const bob = 'did:plc:bob';
const resource = 'https://afterm.at/mcp';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

const client = (id: string, over: Partial<OAuthClient> = {}): OAuthClient => ({
  clientId: id,
  kind: 'dcr',
  name: `Client ${id}`,
  redirectUris: [CALLBACK],
  createdAt: '2026-12-11T00:00:00.000Z',
  ...over
});

let clock: number;
let db: DatabaseSync;
let store: OAuthStore;
const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const advance = (s: number) => (clock += s * 1000);

beforeEach(() => {
  clock = Date.parse('2026-12-11T12:00:00.000Z');
  db = openDatabase(':memory:');
  store = new OAuthStore(db, () => clock);
});

const request = (clientId = 'a') =>
  store.createRequest({ clientId, redirectUri: CALLBACK, state: 'xyz', codeChallenge: 'chal', resource, scope: 'expenses' });

const connected = (user = alice, c = client('a'), uri = CALLBACK) => {
  store.saveClient(c);
  const conn = store.connect(user, c, uri);
  return { conn, pair: store.issueTokens(conn.id, resource, 'expenses') };
};

describe('OAuthStore', () => {
  it('opens an existing v2 database and migrates to v3', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'oauth-')), 'app.db');
    const v2 = new DatabaseSync(path);
    v2.exec(`CREATE TABLE ledger_entries (seq INTEGER PRIMARY KEY, group_did TEXT NOT NULL, uri TEXT NOT NULL UNIQUE,
      cid TEXT NOT NULL, collection TEXT NOT NULL, created_by TEXT, created_at TEXT, record TEXT NOT NULL);
      CREATE TABLE migrated_groups (group_did TEXT PRIMARY KEY, migrated_at TEXT NOT NULL);
      INSERT INTO migrated_groups VALUES ('g', 'now');
      CREATE TABLE confirmations (group_did TEXT NOT NULL, uri TEXT NOT NULL, user_did TEXT NOT NULL, cid TEXT NOT NULL,
      history_uri TEXT, confirmed_at TEXT NOT NULL, PRIMARY KEY (uri, user_did));
      PRAGMA user_version = 2;`);
    v2.close();
    const migrated = openDatabase(path);
    expect(migrated.prepare('PRAGMA user_version').get()).toEqual({ user_version: 4 });
    expect(migrated.prepare('SELECT group_did FROM migrated_groups').all()).toEqual([{ group_did: 'g' }]);
    expect(migrated.prepare('SELECT COUNT(*) AS n FROM oauth_tokens').get()).toEqual({ n: 0 });
    migrated.close();
  });

  it('issues a code once', () => {
    const req = request();
    const code = store.issueCode(req.id, alice)!;
    expect(store.redeemCode(code)).toEqual({
      clientId: 'a',
      redirectUri: CALLBACK,
      state: 'xyz',
      codeChallenge: 'chal',
      resource,
      scope: 'expenses',
      user: alice
    });
    expect(store.redeemCode(code)).toBeNull();
    expect(store.issueCode(req.id, alice)).toBeNull();
  });

  it('expires requests and codes', () => {
    const req = request();
    advance(601);
    expect(store.request(req.id)).toBeNull();
    const req2 = request();
    const code = store.issueCode(req2.id, alice)!;
    advance(301);
    expect(store.redeemCode(code)).toBeNull();
  });

  it('verifies access tokens until expiry', () => {
    const { pair } = connected();
    expect(store.verifyAccess(pair.accessToken)).toMatchObject({ user: alice, resource, scope: 'expenses', clientId: 'a' });
    expect(store.verifyAccess('nope')).toBeNull();
    advance(3601);
    expect(store.verifyAccess(pair.accessToken)).toBeNull();
  });

  it('stores only hashes', () => {
    const { pair } = connected();
    const code = store.issueCode(request().id, alice)!;
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'oauth%'").all() as {
      name: string;
    }[];
    expect(tables.length).toBeGreaterThan(0);
    for (const { name } of tables) {
      for (const row of db.prepare(`SELECT * FROM ${name}`).all()) {
        for (const v of Object.values(row as object)) {
          for (const secret of [pair.accessToken, pair.refreshToken, code]) expect(String(v)).not.toContain(secret);
        }
      }
    }
  });

  it('rotates refresh tokens', () => {
    const { pair } = connected();
    const next = store.refresh(pair.refreshToken, 'a');
    expect(next).toMatchObject({ expiresIn: 3600, scope: 'expenses' });
    const rotated = next as Exclude<typeof next, 'reused' | null>;
    expect(rotated.refreshToken).not.toBe(pair.refreshToken);
    expect(store.verifyAccess(pair.accessToken)).not.toBeNull();
    advance(10);
    expect(store.refresh(pair.refreshToken, 'a')).toBe('reused');
    expect(store.verifyAccess(rotated.accessToken)).not.toBeNull();
    expect(store.connections(alice)).toHaveLength(1);
    advance(21);
    expect(store.refresh(pair.refreshToken, 'a')).toBe('reused');
    expect(store.verifyAccess(pair.accessToken)).toBeNull();
    expect(store.verifyAccess(rotated.accessToken)).toBeNull();
    expect(store.refresh(rotated.refreshToken, 'a')).toBeNull();
    expect(store.connections(alice)).toEqual([]);
  });

  it('refuses refresh from another client', () => {
    const { pair } = connected();
    expect(store.refresh(pair.refreshToken, 'other')).toBeNull();
    expect(store.refresh('unknown', 'a')).toBeNull();
    expect(store.refresh(pair.refreshToken, 'a')).not.toBeNull();
  });

  it('replaces a connection with the same redirect host', () => {
    const a = connected(alice, client('a'));
    const bobs = connected(bob, client('a'));
    const b = connected(alice, client('b'));
    const rows = store.connections(alice);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: b.conn.id, clientId: 'b', redirectHost: 'claude.ai' });
    expect(store.verifyAccess(a.pair.accessToken)).toBeNull();
    expect(store.refresh(a.pair.refreshToken, 'a')).toBeNull();
    expect(store.verifyAccess(b.pair.accessToken)).not.toBeNull();
    expect(store.verifyAccess(bobs.pair.accessToken)).not.toBeNull();
    expect(store.connections(bob)).toHaveLength(1);
  });

  it('keeps connections with different redirect hosts', () => {
    connected(alice, client('a'));
    connected(alice, client('b', { redirectUris: ['http://localhost:3000/cb'] }), 'http://localhost:3000/cb');
    expect(store.connections(alice)).toHaveLength(2);
  });

  it("disconnect only touches the owner's connection", () => {
    const { conn, pair } = connected();
    expect(store.disconnect(bob, conn.id)).toBe(false);
    expect(store.verifyAccess(pair.accessToken)).not.toBeNull();
    expect(store.disconnect(alice, conn.id)).toBe(true);
    expect(store.verifyAccess(pair.accessToken)).toBeNull();
    expect(store.disconnect(alice, conn.id)).toBe(false);
  });

  it('revokes the whole connection by either token, for the owning client only', () => {
    const { pair } = connected();
    store.revoke(pair.accessToken, 'other');
    expect(store.verifyAccess(pair.accessToken)).not.toBeNull();
    store.revoke(pair.refreshToken, 'a');
    expect(store.verifyAccess(pair.accessToken)).toBeNull();
    expect(store.connections(alice)).toEqual([]);
  });

  it('names the owner of a token, rotated or not', () => {
    const { conn, pair } = connected();
    expect(store.tokenOwner(pair.refreshToken)).toEqual({ user: alice, clientId: 'a', connectionId: conn.id });
    store.refresh(pair.refreshToken, 'a');
    expect(store.tokenOwner(pair.refreshToken)).toEqual({ user: alice, clientId: 'a', connectionId: conn.id });
    expect(store.tokenOwner(pair.accessToken)?.user).toBe(alice);
    expect(store.tokenOwner('nope')).toBeNull();
  });

  it('prunes unapproved DCR clients after a day', () => {
    const created = new Date(clock).toISOString();
    store.saveClient(client('old', { createdAt: created }));
    store.saveClient(client('cimd', { kind: 'cimd', createdAt: created }));
    connected(alice, client('used', { createdAt: created }));
    expect(store.unapprovedClientCount()).toBe(1);
    advance(23 * 3600);
    expect(store.pruneClients()).toBe(0);
    advance(2 * 3600);
    expect(store.pruneClients()).toBe(1);
    expect(store.client('old')).toBeNull();
    expect(store.client('cimd')).not.toBeNull();
    expect(store.client('used')).not.toBeNull();
    expect(store.unapprovedClientCount()).toBe(0);
  });

  it('keeps DCR clients that were once approved, even after the connection is gone', () => {
    const { conn } = connected(alice, client('used', { createdAt: new Date(clock).toISOString() }));
    store.disconnect(alice, conn.id);
    expect(store.unapprovedClientCount()).toBe(0);
    advance(25 * 3600);
    expect(store.pruneClients()).toBe(0);
    expect(store.client('used')).not.toBeNull();
  });

  it('purges expired requests and codes when a request is created', () => {
    request();
    store.issueCode(request().id, alice);
    advance(601);
    request();
    expect(count('oauth_requests')).toBe(1);
    expect(count('oauth_codes')).toBe(0);
  });

  it('purges expired access tokens but keeps rotated refresh tokens for reuse detection', () => {
    const { pair } = connected();
    const next = store.refresh(pair.refreshToken, 'a') as Exclude<ReturnType<typeof store.refresh>, 'reused' | null>;
    expect(count('oauth_tokens')).toBe(4);
    advance(3601);
    store.refresh(next.refreshToken, 'a');
    expect(count('oauth_tokens')).toBe(4);
    expect(store.refresh(pair.refreshToken, 'a')).toBe('reused');
    expect(store.connections(alice)).toEqual([]);
  });

  it('round-trips a client', () => {
    const c = client('a', { secretHash: 'h', fetchedAt: '2026-12-11T01:00:00.000Z' });
    store.saveClient(c);
    expect(store.client('a')).toEqual(c);
    store.saveClient({ ...c, name: 'Renamed' });
    expect(store.client('a')?.name).toBe('Renamed');
  });

  it('stamps lastUsedAt', () => {
    const { pair } = connected();
    expect(store.connections(alice)[0]?.lastUsedAt).toBeNull();
    store.verifyAccess(pair.accessToken);
    const first = store.connections(alice)[0]?.lastUsedAt;
    expect(first).toBe(new Date(clock).toISOString());
    advance(30);
    store.verifyAccess(pair.accessToken);
    expect(store.connections(alice)[0]?.lastUsedAt).toBe(first);
    advance(31);
    store.verifyAccess(pair.accessToken);
    expect(store.connections(alice)[0]?.lastUsedAt).toBe(new Date(clock).toISOString());
  });
});
