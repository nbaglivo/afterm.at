import { type ReactNode, createContext, useContext, useEffect, useMemo, useState } from 'react';
import { type Dict, type Params, en } from './en.ts';
import { es } from './es.ts';

export type Language = 'en' | 'es';
export const LANGUAGES: readonly Language[] = ['en', 'es'];
export const isLanguage = (v: unknown): v is Language => LANGUAGES.includes(v as Language);

const DICTS: Record<Language, Dict> = { en, es };
/** The locale dates and plain numbers are formatted in: Spanish is Rioplatense. */
const LOCALES: Record<Language, string> = { en: 'en', es: 'es-AR' };

/** The first language the browser lists that the app speaks, else English. No location involved. */
export function detectLanguage(
  languages: readonly string[] = typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language]
): Language {
  for (const tag of languages) {
    const base = tag?.split('-')[0]?.toLowerCase();
    if (isLanguage(base)) return base;
  }
  return 'en';
}

const PENDING = 'afterm.pendingLanguage';

/**
 * A language chosen in Settings that the session could not save. It is kept
 * for this tab across signing in again, then saved by the new session.
 */
export const pendingLanguage = {
  get(): Language | null {
    try {
      const v = sessionStorage.getItem(PENDING);
      return isLanguage(v) ? v : null;
    } catch {
      return null;
    }
  },
  set(language: Language) {
    try {
      sessionStorage.setItem(PENDING, language);
    } catch {
      // No storage: the choice is lost with the sign-in, as for a reload.
    }
  },
  clear() {
    try {
      sessionStorage.removeItem(PENDING);
    } catch {
      // Nothing kept.
    }
  }
};

type I18n = { language: Language; locale: string; t: Dict; setLanguage: (language: Language) => void };

const Context = createContext<I18n>({ language: 'en', locale: LOCALES.en, t: en, setLanguage: () => {} });

/** Holds the UI language; `initial` defaults to what the browser asks for. */
export function I18nProvider({ initial, children }: { initial?: Language; children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(() => initial ?? pendingLanguage.get() ?? detectLanguage());
  const value = useMemo(
    () => ({ language, locale: LOCALES[language], t: DICTS[language], setLanguage }),
    [language]
  );
  useEffect(() => {
    document.documentElement.lang = LOCALES[language];
  }, [language]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useI18n = () => useContext(Context);
/** The dictionary of the UI language. */
export const useT = () => useContext(Context).t;
/** The locale for dates and plain numbers. */
export const useLocale = () => useContext(Context).locale;

type Msg = string | ((p: Params) => string);
type Coded = { code?: string; error?: string; message?: string; params?: Params; errors?: Coded[] };

function lookup(t: Dict, code: string | undefined, params: Params = {}): string | undefined {
  const msg = code ? (t.errors as Record<string, Msg>)[code] : undefined;
  return typeof msg === 'function' ? msg(params) : msg;
}

/**
 * An error as text in the UI language: field errors and API errors by their
 * code, falling back to the server's English message. `overrides` give a code
 * its meaning in one place, such as InvalidHandle on a group's handle.
 */
export function errorText(t: Dict, err: unknown, overrides: Partial<Record<string, string>> = {}): string {
  if (!err || typeof err !== 'object') return t.errors.Error;
  const e = err as Coded;
  if (e.errors?.length) return [...new Set(e.errors.map((f) => errorText(t, f, overrides)))].join('. ');
  const code = e.code ?? e.error;
  if (code && overrides[code]) return overrides[code];
  const text = lookup(t, code, e.params);
  if (text) return text;
  if (code && e.message) return e.message;
  return t.errors.Error;
}

/** Codes the backend's redirects put in `?error=`. */
export type RedirectError = 'LoginFailed' | 'GroupFailed' | 'NotAMember' | 'GroupSignIn' | 'GroupNotReady' | 'Error';
const REDIRECT_ERRORS: Record<string, RedirectError> = {
  login: 'LoginFailed',
  group: 'GroupFailed',
  notMember: 'NotAMember',
  groupSignIn: 'GroupSignIn',
  groupNotReady: 'GroupNotReady'
};

/**
 * The error a redirect left in `?error=`, read once and then taken out of the
 * address, so a reload doesn't show it again. The `also` parameters the
 * caller reads itself go with it.
 */
// The landing page is also rendered at build time, where there is no location.
const search = () => (typeof location === 'undefined' ? '' : (location.search ?? ''));

export function useRedirectError(also: readonly string[] = []): RedirectError | null {
  const [code] = useState<RedirectError | null>(() => {
    const value = new URLSearchParams(search()).get('error');
    return value ? (REDIRECT_ERRORS[value] ?? 'Error') : null;
  });
  const [drop] = useState(() => {
    const query = new URLSearchParams(search());
    return also.filter((key) => query.has(key));
  });
  useEffect(() => {
    if (!code && !drop.length) return;
    const url = new URL(window.location.href);
    for (const key of ['error', ...drop]) url.searchParams.delete(key);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [code, drop]);
  return code;
}

export type { Dict };
