import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { Auth } from './auth/oauth.ts';
import { FileStore } from './auth/store.ts';
import { loadConfig } from './config.ts';
import { createAvatarLookup } from './profiles.ts';
import { createApp } from './routes/app.ts';
import { HostStorage, hostInfoFrom } from './storage/host.ts';
import { getLanguage, setLanguage } from './storage/preferences.ts';

const config = loadConfig();
const auth = await Auth.create(config, {
  state: new FileStore(join(config.dataDir, 'oauth-state.json')),
  sessions: new FileStore(join(config.dataDir, 'oauth-sessions.json'))
});
const storage = new HostStorage(auth.names, hostInfoFrom(config.groupHostUrl));
const app = createApp({
  auth,
  storage,
  preferences: { getLanguage, setLanguage },
  config,
  avatars: createAvatarLookup()
});

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, ({ port }) => {
  console.log(`Afterm.at backend on http://${config.host}:${port} (group host ${config.groupHostUrl})`);
});
