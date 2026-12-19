export type Config = {
  /** Where this backend is reached; https makes it a confidential OAuth client. */
  publicUrl: string;
  /** Where the SPA is served; the browser is sent back here after OAuth. */
  webUrl: string;
  /** The group host new groups are created on (`org.atgrp.internal.createGroup`). */
  groupHostUrl: string;
  /** The group host's web console, linked from each group's settings. */
  groupConsoleUrl?: string;
  plcDirectoryUrl: string;
  handleResolver?: string;
  /** A gin directory, used to find a person's groups on other hosts. */
  directoryUrl?: string;
  cookieSecret: string;
  /** A private ES256 JWK, required when publicUrl is https. */
  privateKeyJwk?: string;
  dataDir: string;
  groupNamespace: 'org.atgrp' | 'fyi.opensocial';
  port: number;
  /** The address the backend listens on; 0.0.0.0 in a container. */
  host: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 3000);
  const publicUrl = env.PUBLIC_URL ?? `http://127.0.0.1:${port}`;
  const cookieSecret = env.COOKIE_SECRET;
  if (!cookieSecret || cookieSecret.length < 32) {
    throw new Error('COOKIE_SECRET must be set to at least 32 characters');
  }
  const config: Config = {
    publicUrl,
    webUrl: env.WEB_URL ?? 'http://127.0.0.1:5173',
    groupHostUrl: env.GROUP_HOST_URL ?? 'http://localhost:2600',
    plcDirectoryUrl: env.PLC_URL ?? 'https://plc.directory',
    cookieSecret,
    dataDir: env.DATA_DIR ?? '.data',
    groupNamespace: env.GROUP_NAMESPACE === 'fyi.opensocial' ? 'fyi.opensocial' : 'org.atgrp',
    port,
    host: env.HOST ?? '127.0.0.1'
  };
  if (env.GROUP_CONSOLE_URL) config.groupConsoleUrl = env.GROUP_CONSOLE_URL;
  if (env.DIRECTORY_URL) config.directoryUrl = env.DIRECTORY_URL;
  if (env.HANDLE_RESOLVER) config.handleResolver = env.HANDLE_RESOLVER;
  if (env.PRIVATE_KEY_JWK) config.privateKeyJwk = env.PRIVATE_KEY_JWK;
  if (publicUrl.startsWith('https:') && !config.privateKeyJwk) {
    throw new Error('PRIVATE_KEY_JWK is required for a confidential client (https PUBLIC_URL)');
  }
  return config;
}
