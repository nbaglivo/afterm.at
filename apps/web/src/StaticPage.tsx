import { StrictMode, useEffect } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { Assistants } from './Assistants.tsx';
import { PlainLinks } from './bits.tsx';
import { Privacy, Support } from './Doc.tsx';
import { I18nProvider, type Language, detectLanguage, isLanguage, pendingLanguage, useI18n } from './i18n/index.tsx';
import { route } from './router.ts';

/** The pages open to anyone, sent whole by the web server and run without the app. */
export const STATIC_PAGES = { privacy: Privacy, support: Support, assistants: Assistants } as const;
export type StaticName = keyof typeof STATIC_PAGES;
export const isStaticName = (v: unknown): v is StaticName => typeof v === 'string' && Object.hasOwn(STATIC_PAGES, v);

export function StaticPage({ page, language }: { page: StaticName; language: Language }) {
  const Page = STATIC_PAGES[page];
  return (
    <I18nProvider initial={language}>
      <PlainLinks value={true}>
        <PreferredLanguage sent={language} />
        <Page />
      </PlainLinks>
    </I18nProvider>
  );
}

/** The server picks the language from the browser's first choice; this browser may prefer another. */
function PreferredLanguage({ sent }: { sent: Language }) {
  const { setLanguage } = useI18n();
  useEffect(() => {
    const wanted = pendingLanguage.get() ?? detectLanguage();
    if (wanted !== sent) setLanguage(wanted);
  }, [sent, setLanguage]);
  return null;
}

/** Makes the buttons of a page the web server sent work. Returns how to undo it. */
export function hydrateStatic(root: HTMLElement): () => void {
  const { page, language } = root.dataset;
  if (!isStaticName(page) || !isLanguage(language)) throw new Error('not a static page');
  const react = hydrateRoot(
    root,
    <StrictMode>
      <StaticPage page={page} language={language} />
    </StrictMode>
  );
  // After a reload here, going back to an entry the app pushed doesn't load it by itself.
  const onPop = () => {
    if (route(location.pathname).page !== page) location.reload();
  };
  window.addEventListener('popstate', onPop);
  return () => {
    window.removeEventListener('popstate', onPop);
    react.unmount();
  };
}
