import './fonts.ts';
import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { isLanguage } from './i18n/index.tsx';

// A signed-out page the web server rendered (see prerender.tsx) is hydrated in
// its language; otherwise the app replaces the frame.
const root = document.getElementById('root')!;
const landing = root.dataset.landing;
if (isLanguage(landing)) {
  hydrateRoot(
    root,
    <StrictMode>
      <App landing={landing} />
    </StrictMode>
  );
} else {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
