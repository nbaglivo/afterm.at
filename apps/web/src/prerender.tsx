import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { I18nProvider, LANGUAGES, type Language } from './i18n/index.tsx';
import { Login } from './Login.tsx';
import { Boot } from './Skeleton.tsx';

// Build-time only (vite.config.ts): never imported by the app itself.

/** The app's frame, painted while /api/me runs. */
export const bootMarkup = () => renderToStaticMarkup(<Boot />);

/** The signed-out pages: `/` and every app path sign in, `/signup` creates an account. */
export const LANDINGS = { landing: false, signup: true } as const;
export type Landing = keyof typeof LANDINGS;

/**
 * A signed-out page as the app renders it, for the browser to hydrate. The web
 * server hands it out, instead of index.html, to requests without a session.
 */
export const landingMarkup = (landing: Landing, language: Language) =>
  renderToString(
    <I18nProvider initial={language}>
      <Login signup={LANDINGS[landing]} />
    </I18nProvider>
  );

/** index.html with the given page in place of the frame. */
export function withLanding(html: string, boot: string, landing: Landing, language: Language): string {
  const root = `<div id="root">${boot}</div>`;
  if (!html.includes(root)) throw new Error('index.html has no prerendered frame to replace');
  return html
    .replace(root, `<div id="root" data-landing="${language}">${landingMarkup(landing, language)}</div>`)
    .replace('<html lang="en">', `<html lang="${language}">`);
}

export const landingFiles = (): { file: string; landing: Landing; language: Language }[] =>
  (Object.keys(LANDINGS) as Landing[]).flatMap((landing) =>
    LANGUAGES.map((language) => ({ file: `${landing}.${language}.html`, landing, language }))
  );
