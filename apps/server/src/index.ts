import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { Auth } from './auth/oauth.ts';
import { FileStore } from './auth/store.ts';
import { loadConfig } from './config.ts';
import { HostDirectory } from './groups/directory.ts';
import { GroupFinder } from './groups/finder.ts';
import { GroupSearch } from './groups/search.ts';
import { SqliteGroupSearch } from './storage/group-search.ts';
import { SqliteWelcome } from './storage/welcome.ts';
import { SqlitePendingSetup } from './storage/pending-setup.ts';
import { oauthFetch } from './auth/oauth-fetch.ts';
import { outboundFetch } from './groups/outbound-fetch.ts';
import { OAuthStore } from './oauth/store.ts';
import { createProfiles } from './profiles.ts';
import { createExpenses } from './expenses/service.ts';
import { createApp } from './routes/app.ts';
import { scheduleBackups } from './storage/backup.ts';
import { openDatabase, SqliteLedger } from './storage/ledger-db.ts';
import { MigratingLedger } from './storage/ledger.ts';
import { CachedDirectory } from './storage/cached.ts';
import { actorGroups, HostStorage, hostInfoFrom } from './storage/host.ts';
import { HistoryService } from './history/service.ts';
import { SqliteConfirmations } from './storage/confirmations.ts';
import { PdsHistory } from './storage/history.ts';
import { getLanguage, setLanguage } from './storage/preferences.ts';
import { startTelemetry } from './telemetry/sdk.ts';
import { log } from './telemetry/log.ts';
import { installCrashHandlers } from './telemetry/crash.ts';

const telemetry = startTelemetry(process.env);
installCrashHandlers({
  on: (event, fn) => {
    process.on(event, fn);
  },
  log,
  flush: () => telemetry?.shutdown(2000) ?? Promise.resolve(),
  exit: (code) => process.exit(code)
});
const config = loadConfig();
const outbound = outboundFetch(config.publicUrl);
const auth = await Auth.create(
  config,
  {
    state: new FileStore(join(config.dataDir, 'oauth-state.json')),
    sessions: new FileStore(join(config.dataDir, 'oauth-sessions.json'))
  },
  outbound.guarded ? outbound.fetch : undefined,
  oauthFetch(config.publicUrl)
);
const finder = new GroupFinder({ resolve: (id) => auth.resolveIdentity(id), fetch: outbound.fetch });
const storage = new CachedDirectory(new HostStorage(auth.names, hostInfoFrom(config.groupHostUrl)));
const db = openDatabase(join(config.dataDir, 'afterm.db'));
scheduleBackups(db, join(config.dataDir, 'backups'));
const ledger = new MigratingLedger(new SqliteLedger(db), storage);
const history = new HistoryService(new SqliteConfirmations(db), new PdsHistory());
const profiles = createProfiles();
const oauthStore = new OAuthStore(db);
const groupSearch = config.directoryUrl
  ? {
      choice: new SqliteGroupSearch(db),
      search: new GroupSearch({
        directory: new HostDirectory({ url: config.directoryUrl, fetch: outbound.fetch }),
        list: (p, hostDid, opts) => actorGroups(auth.names, p, hostDid, opts),
        resolve: (did) => auth.resolveIdentity(did),
        fetch: outbound.fetch,
        ownHost: config.groupHostUrl
      })
    }
  : undefined;
const resource = `${config.publicUrl}/mcp`;
const app = createApp({
  auth,
  finder,
  storage,
  ledger,
  history,
  preferences: { getLanguage, setLanguage },
  config,
  welcome: new SqliteWelcome(db),
  pendingSetup: new SqlitePendingSetup(db),
  groupSearch,
  avatars: profiles.avatars,
  displayNames: profiles.displayNames,
  oauth: { store: oauthStore, issuer: config.publicUrl, resource, webUrl: config.webUrl },
  mcp: {
    store: oauthStore,
    issuer: config.publicUrl,
    resource,
    tools: {
      auth,
      storage,
      expenses: createExpenses({ auth, storage, ledger, history, historyTimeoutMs: 3000 }),
      displayNames: profiles.displayNames,
      webUrl: config.webUrl
    }
  }
});

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, ({ port }) => {
  log.info('server.start', { host: config.host, port, groupHost: config.groupHostUrl });
});

process.on('SIGTERM', async () => {
  try {
    await telemetry?.shutdown(5000);
  } finally {
    process.exit(0);
  }
});
