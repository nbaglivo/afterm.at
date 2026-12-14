import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Plugin, defineConfig } from 'vite';
import { type Landing, bootMarkup, landingFiles, withLanding } from './src/prerender.tsx';

const PUBLIC = /^\/(privacy|support|assistants)(\/|$)/;

/**
 * Which signed-out page a request gets, as deploy/web.Caddyfile decides it in
 * production: none with a session cookie, on public pages, or for a file.
 */
export function landingFor(path: string, cookie = ''): Landing | null {
  if (/(^|;\s*)afterm_session=/.test(cookie) || PUBLIC.test(path) || /\.[^/]*$/.test(path)) return null;
  return path === '/signup' ? 'signup' : 'landing';
}

/** The language of a signed-out page, from the browser's first choice. */
export const languageFor = (acceptLanguage = '') => (/^\s*es\b/i.test(acceptLanguage) ? 'es' : 'en');

/**
 * Paints the app's frame from the HTML itself, before any script has loaded, and
 * writes the signed-out pages beside index.html, so no one sees the other's.
 */
const prerender = (): Plugin => {
  let outDir = '';
  const boot = bootMarkup();
  return {
    name: 'prerender',
    configResolved: (config) => {
      outDir = resolve(config.root, config.build.outDir);
    },
    transformIndexHtml: (html) => html.replace('<div id="root"></div>', `<div id="root">${boot}</div>`),
    configureServer: (server) => {
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url ?? '/').split('?')[0]!;
        const page = req.method === 'GET' && req.headers.accept?.includes('text/html') && !/^\/(api|oauth)\//.test(path)
          ? landingFor(path, req.headers.cookie)
          : null;
        if (!page) return next();
        try {
          // Loaded per request, so edits to the landing page show without a restart.
          const fresh = (await server.ssrLoadModule('/src/prerender.tsx')) as typeof import('./src/prerender.tsx');
          const html = await server.transformIndexHtml(req.url!, readFileSync(resolve(server.config.root, 'index.html'), 'utf8'));
          res.setHeader('Content-Type', 'text/html');
          res.end(fresh.withLanding(html, boot, page, languageFor(req.headers['accept-language'])));
        } catch (err) {
          next(err);
        }
      });
    },
    closeBundle: () => {
      const index = resolve(outDir, 'index.html');
      let html: string;
      try {
        html = readFileSync(index, 'utf8');
      } catch {
        return;
      }
      for (const { file, landing, language } of landingFiles()) {
        writeFileSync(resolve(outDir, file), withLanding(html, boot, landing, language));
      }
    }
  };
};

export default defineConfig({
  plugins: [react(), prerender()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3000', '/oauth': 'http://127.0.0.1:3000' }
  },
  test: { name: 'web', environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'] }
});
