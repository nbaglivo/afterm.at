import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const ACCESS_TTL_S = 3600,
  CODE_TTL_S = 300,
  REQUEST_TTL_S = 600,
  REUSE_GRACE_S = 30;

const PRUNE_AFTER_MS = 24 * 3600 * 1000;
const STAMP_EVERY_MS = 60 * 1000;

export type OAuthClient = {
  clientId: string;
  kind: 'cimd' | 'dcr';
  name: string;
  redirectUris: string[];
  /** DCR clients that asked for client_secret_post/basic; hash only. */
  secretHash?: string;
  createdAt: string;
  fetchedAt?: string;
};

export type AuthRequest = {
  id: string;
  clientId: string;
  redirectUri: string;
  state?: string;
  codeChallenge: string;
  resource: string;
  scope: string;
  expiresAt: number;
};

export type Connection = {
  id: string;
  user: string;
  clientId: string;
  clientName: string;
  clientKind: 'cimd' | 'dcr';
  redirectHost: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export type TokenPair = { accessToken: string; refreshToken: string; expiresIn: number; scope: string };

export type AccessGrant = {
  user: string;
  connectionId: string;
  clientId: string;
  resource: string;
  scope: string;
  expiresAt: number;
};

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

const newToken = () => randomBytes(32).toString('base64url');

type ClientRow = {
  client_id: string;
  kind: 'cimd' | 'dcr';
  name: string;
  redirect_uris: string;
  secret_hash: string | null;
  created_at: string;
  fetched_at: string | null;
};

type RequestRow = {
  id: string;
  client_id: string;
  redirect_uri: string;
  state: string | null;
  code_challenge: string;
  resource: string;
  scope: string;
  expires_at: number;
};

type CodeRow = Omit<RequestRow, 'id'> & { user_did: string };

type ConnectionRow = {
  id: string;
  user_did: string;
  client_id: string;
  client_name: string;
  client_kind: 'cimd' | 'dcr';
  redirect_host: string;
  created_at: string;
  last_used_at: string | null;
};

const toConnection = (r: ConnectionRow): Connection => ({
  id: r.id,
  user: r.user_did,
  clientId: r.client_id,
  clientName: r.client_name,
  clientKind: r.client_kind,
  redirectHost: r.redirect_host,
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at
});

/** OAuth clients, pending requests, codes, connections and tokens, kept in the app's SQLite database. Tokens and codes are stored as SHA-256 only; times come from the injected clock, in ms. */
export class OAuthStore {
  private readonly db: DatabaseSync;
  private readonly now: () => number;

  constructor(db: DatabaseSync, now: () => number = Date.now) {
    this.db = db;
    this.now = now;
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  saveClient(c: OAuthClient): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO oauth_clients (client_id, kind, name, redirect_uris, secret_hash, created_at, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(c.clientId, c.kind, c.name, JSON.stringify(c.redirectUris), c.secretHash ?? null, c.createdAt, c.fetchedAt ?? null);
  }

  client(clientId: string): OAuthClient | null {
    const r = this.db.prepare('SELECT * FROM oauth_clients WHERE client_id = ?').get(clientId) as ClientRow | undefined;
    if (!r) return null;
    return {
      clientId: r.client_id,
      kind: r.kind,
      name: r.name,
      redirectUris: JSON.parse(r.redirect_uris),
      ...(r.secret_hash ? { secretHash: r.secret_hash } : {}),
      createdAt: r.created_at,
      ...(r.fetched_at ? { fetchedAt: r.fetched_at } : {})
    };
  }

  /** DCR clients that were never approved. */
  unapprovedClientCount(): number {
    const r = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM oauth_clients WHERE kind = 'dcr' AND approved_at IS NULL`
      )
      .get() as { n: number };
    return r.n;
  }

  /** Deletes DCR clients that were never approved and are older than 24 h. */
  pruneClients(): number {
    const cutoff = new Date(this.now() - PRUNE_AFTER_MS).toISOString();
    const r = this.db
      .prepare(
        `DELETE FROM oauth_clients WHERE kind = 'dcr' AND created_at < ? AND approved_at IS NULL`
      )
      .run(cutoff);
    return Number(r.changes);
  }

  createRequest(r: Omit<AuthRequest, 'id' | 'expiresAt'>): AuthRequest {
    // unauthenticated callers reach this, so clear what has expired
    this.db.prepare('DELETE FROM oauth_requests WHERE expires_at <= ?').run(this.now());
    this.db.prepare('DELETE FROM oauth_codes WHERE expires_at <= ?').run(this.now());
    const req: AuthRequest = { ...r, id: newToken(), expiresAt: this.now() + REQUEST_TTL_S * 1000 };
    this.db
      .prepare(
        `INSERT INTO oauth_requests (id, client_id, redirect_uri, state, code_challenge, resource, scope, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.id, req.clientId, req.redirectUri, req.state ?? null, req.codeChallenge, req.resource, req.scope, req.expiresAt);
    return req;
  }

  request(id: string): AuthRequest | null {
    const r = this.db.prepare('SELECT * FROM oauth_requests WHERE id = ?').get(id) as RequestRow | undefined;
    if (!r || r.expires_at <= this.now()) return null;
    return {
      id: r.id,
      clientId: r.client_id,
      redirectUri: r.redirect_uri,
      ...(r.state !== null ? { state: r.state } : {}),
      codeChallenge: r.code_challenge,
      resource: r.resource,
      scope: r.scope,
      expiresAt: r.expires_at
    };
  }

  deleteRequest(id: string): void {
    this.db.prepare('DELETE FROM oauth_requests WHERE id = ?').run(id);
  }

  /** Consumes the request and returns a single-use code for it, or null if it is gone or expired. */
  issueCode(requestId: string, user: string): string | null {
    const req = this.request(requestId);
    this.deleteRequest(requestId);
    if (!req) return null;
    const code = newToken();
    this.db
      .prepare(
        `INSERT INTO oauth_codes (code_hash, user_did, client_id, redirect_uri, state, code_challenge, resource, scope, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        hashToken(code),
        user,
        req.clientId,
        req.redirectUri,
        req.state ?? null,
        req.codeChallenge,
        req.resource,
        req.scope,
        this.now() + CODE_TTL_S * 1000
      );
    return code;
  }

  redeemCode(code: string): (Omit<AuthRequest, 'id' | 'expiresAt'> & { user: string }) | null {
    const hash = hashToken(code);
    const r = this.db.prepare('SELECT * FROM oauth_codes WHERE code_hash = ?').get(hash) as CodeRow | undefined;
    if (!r) return null;
    this.db.prepare('DELETE FROM oauth_codes WHERE code_hash = ?').run(hash);
    if (r.expires_at <= this.now()) return null;
    return {
      clientId: r.client_id,
      redirectUri: r.redirect_uri,
      ...(r.state !== null ? { state: r.state } : {}),
      codeChallenge: r.code_challenge,
      resource: r.resource,
      scope: r.scope,
      user: r.user_did
    };
  }

  /** Replaces the user's connection with the same redirect host, if any; its tokens stop working at once. */
  connect(user: string, client: OAuthClient, redirectUri: string): Connection {
    const redirectHost = new URL(redirectUri).host;
    const conn: Connection = {
      id: newToken(),
      user,
      clientId: client.clientId,
      clientName: client.name,
      clientKind: client.kind,
      redirectHost,
      createdAt: this.iso(),
      lastUsedAt: null
    };
    this.db.exec('BEGIN');
    try {
      const old = this.db
        .prepare('SELECT id FROM oauth_connections WHERE user_did = ? AND redirect_host = ?')
        .all(user, redirectHost) as { id: string }[];
      for (const { id } of old) this.removeConnection(id);
      this.db.prepare('UPDATE oauth_clients SET approved_at = ? WHERE client_id = ? AND approved_at IS NULL').run(conn.createdAt, client.clientId);
      this.db
        .prepare(
          `INSERT INTO oauth_connections (id, user_did, client_id, client_name, client_kind, redirect_host, created_at, last_used_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`
        )
        .run(conn.id, user, conn.clientId, conn.clientName, conn.clientKind, redirectHost, conn.createdAt);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return conn;
  }

  issueTokens(connectionId: string, resource: string, scope: string): TokenPair {
    const pair: TokenPair = { accessToken: newToken(), refreshToken: newToken(), expiresIn: ACCESS_TTL_S, scope };
    const insert = this.db.prepare(
      'INSERT INTO oauth_tokens (token_hash, connection_id, kind, resource, scope, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insert.run(hashToken(pair.accessToken), connectionId, 'access', resource, scope, this.now() + ACCESS_TTL_S * 1000);
    insert.run(hashToken(pair.refreshToken), connectionId, 'refresh', resource, scope, null);
    return pair;
  }

  /** The grant behind an access token; stamps the connection's lastUsedAt at most once a minute. */
  verifyAccess(token: string): AccessGrant | null {
    const r = this.db
      .prepare(
        `SELECT t.connection_id, t.resource, t.scope, t.expires_at, c.user_did, c.client_id, c.last_used_at
           FROM oauth_tokens t JOIN oauth_connections c ON c.id = t.connection_id
          WHERE t.token_hash = ? AND t.kind = 'access'`
      )
      .get(hashToken(token)) as
      | {
          connection_id: string;
          resource: string;
          scope: string;
          expires_at: number;
          user_did: string;
          client_id: string;
          last_used_at: string | null;
        }
      | undefined;
    const now = this.now();
    if (!r || r.expires_at <= now) return null;
    if (!r.last_used_at || now - Date.parse(r.last_used_at) >= STAMP_EVERY_MS) {
      this.db.prepare('UPDATE oauth_connections SET last_used_at = ? WHERE id = ?').run(this.iso(), r.connection_id);
    }
    return {
      user: r.user_did,
      connectionId: r.connection_id,
      clientId: r.client_id,
      resource: r.resource,
      scope: r.scope,
      expiresAt: r.expires_at
    };
  }

  /** Rotates the refresh token. A rotated token seen again answers 'reused'; after the grace period it also revokes the connection. */
  refresh(refreshToken: string, clientId: string): TokenPair | 'reused' | null {
    const hash = hashToken(refreshToken);
    const r = this.db
      .prepare(
        `SELECT t.connection_id, t.resource, t.scope, t.rotated_at, c.client_id
           FROM oauth_tokens t JOIN oauth_connections c ON c.id = t.connection_id
          WHERE t.token_hash = ? AND t.kind = 'refresh'`
      )
      .get(hash) as
      | { connection_id: string; resource: string; scope: string; rotated_at: number | null; client_id: string }
      | undefined;
    if (!r || r.client_id !== clientId) return null;
    if (r.rotated_at !== null) {
      if (this.now() - r.rotated_at > REUSE_GRACE_S * 1000) this.removeConnection(r.connection_id);
      return 'reused';
    }
    this.db
      .prepare(
        `DELETE FROM oauth_tokens WHERE connection_id = ? AND kind = 'access' AND expires_at <= ?`
      )
      .run(r.connection_id, this.now());
    this.db.prepare('UPDATE oauth_tokens SET rotated_at = ? WHERE token_hash = ?').run(this.now(), hash);
    return this.issueTokens(r.connection_id, r.resource, r.scope);
  }

  connections(user: string): Connection[] {
    const rows = this.db
      .prepare('SELECT * FROM oauth_connections WHERE user_did = ? ORDER BY created_at DESC, rowid DESC')
      .all(user) as ConnectionRow[];
    return rows.map(toConnection);
  }

  disconnect(user: string, connectionId: string): boolean {
    const own = this.db.prepare('SELECT 1 FROM oauth_connections WHERE id = ? AND user_did = ?').get(connectionId, user);
    if (!own) return false;
    this.removeConnection(connectionId);
    return true;
  }

  /** Revokes an access or refresh token by removing its whole connection, if the client owns it. */
  revoke(token: string, clientId: string): void {
    const r = this.db
      .prepare(
        `SELECT t.connection_id, c.client_id FROM oauth_tokens t JOIN oauth_connections c ON c.id = t.connection_id
          WHERE t.token_hash = ?`
      )
      .get(hashToken(token)) as { connection_id: string; client_id: string } | undefined;
    if (r && r.client_id === clientId) this.removeConnection(r.connection_id);
  }

  /** Who holds a token, rotated or not; for logs. */
  tokenOwner(token: string): { user: string; clientId: string; connectionId: string } | null {
    const r = this.db
      .prepare(
        `SELECT c.user_did, c.client_id, c.id FROM oauth_tokens t JOIN oauth_connections c ON c.id = t.connection_id
          WHERE t.token_hash = ?`
      )
      .get(hashToken(token)) as { user_did: string; client_id: string; id: string } | undefined;
    return r ? { user: r.user_did, clientId: r.client_id, connectionId: r.id } : null;
  }

  private removeConnection(id: string): void {
    this.db.prepare('DELETE FROM oauth_tokens WHERE connection_id = ?').run(id);
    this.db.prepare('DELETE FROM oauth_connections WHERE id = ?').run(id);
  }
}
