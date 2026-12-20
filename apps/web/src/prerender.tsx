import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { I18nProvider, LANGUAGES, type Language } from './i18n/index.tsx';
import { Login } from './Login.tsx';
import { Boot } from './Skeleton.tsx';
import { STATIC_PAGES, StaticPage, type StaticName } from './StaticPage.tsx';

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

const STATIC_NAMES = Object.keys(STATIC_PAGES) as StaticName[];

/** The page open to anyone at this path, if any. deploy/web.Caddyfile lists the same ones. */
export const staticFor = (path: string): StaticName | null =>
  STATIC_NAMES.find((page) => path === `/${page}` || path === `/${page}/`) ?? null;

export const staticMarkup = (page: StaticName, language: Language) =>
  renderToString(<StaticPage page={page} language={language} />);

/** page.html with the given page in it. */
export function withStatic(html: string, page: StaticName, language: Language): string {
  const root = '<div id="root"><!--page--></div>';
  if (!html.includes(root)) throw new Error('page.html has no place for the page');
  return html
    .replace(root, () => `<div id="root" data-page="${page}" data-language="${language}">${staticMarkup(page, language)}</div>`)
    .replace('<html lang="en">', `<html lang="${language}">`);
}

export const staticFiles = (): { file: string; page: StaticName; language: Language }[] =>
  STATIC_NAMES.flatMap((page) => LANGUAGES.map((language) => ({ file: `${page}.${language}.html`, page, language })));
