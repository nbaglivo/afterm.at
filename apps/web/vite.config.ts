import react from '@vitejs/plugin-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { type Plugin, defineConfig } from 'vite';
import { Boot } from './src/Skeleton.tsx';

/** Paints the app's frame from the HTML itself, before any script has loaded. */
const prerenderBoot = (): Plugin => ({
  name: 'prerender-boot',
  transformIndexHtml: (html) =>
    html.replace('<div id="root"></div>', `<div id="root">${renderToStaticMarkup(createElement(Boot))}</div>`)
});

export default defineConfig({
  plugins: [react(), prerenderBoot()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3000', '/oauth': 'http://127.0.0.1:3000' }
  },
  test: { name: 'web', environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'] }
});
