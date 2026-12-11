import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { Auth } from './auth/oauth.ts';
import { FileStore } from './auth/store.ts';
import { loadConfig } from './config.ts';
import { OAuthStore } from './oauth/store.ts';
import { createAvatarLookup } from './profiles.ts';
import { createApp } from './routes/app.ts';
import { scheduleBackups } from './storage/backup.ts';
import { openDatabase, SqliteLedger } from './storage/ledger-db.ts';
import { MigratingLedger } from './storage/ledger.ts';
import { CachedDirectory } from './storage/cached.ts';
import { HostStorage, hostInfoFrom } from './storage/host.ts';
import { HistoryService } from './history/service.ts';
import { SqliteConfirmations } from './storage/confirmations.ts';
import { PdsHistory } from './storage/history.ts';
import { getLanguage, setLanguage } from './storage/preferences.ts';

const config = loadConfig();
const auth = await Auth.create(config, {
  state: new FileStore(join(config.dataDir, 'oauth-state.json')),
  sessions: new FileStore(join(config.dataDir, 'oauth-sessions.json'))
});
const storage = new CachedDirectory(new HostStorage(auth.names, hostInfoFrom(config.groupHostUrl)));
const db = openDatabase(join(config.dataDir, 'afterm.db'));
scheduleBackups(db, join(config.dataDir, 'backups'));
const ledger = new MigratingLedger(new SqliteLedger(db), storage);
const history = new HistoryService(new SqliteConfirmations(db), new PdsHistory());
const app = createApp({
  auth,
  storage,
  ledger,
  history,
  preferences: { getLanguage, setLanguage },
  config,
  avatars: createAvatarLookup(),
  oauth: {
    store: new OAuthStore(db),
    issuer: config.publicUrl,
    resource: `${config.publicUrl}/mcp`,
    webUrl: config.webUrl
  }
});

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, ({ port }) => {
  console.log(`Afterm.at backend on http://${config.host}:${port} (group host ${config.groupHostUrl})`);
});
