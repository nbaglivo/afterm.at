import { LANGUAGES, useI18n } from './i18n/index.tsx';

/** English · Español, for this visit only: nothing is saved, so a reload goes back to the browser's language. */
export function LanguageSwitch() {
  const { t, language, setLanguage } = useI18n();
  return (
    <span className="lang-switch" role="group" aria-label={t.language.label}>
      {LANGUAGES.map((l, i) => (
        <span key={l}>
          {i > 0 && <span aria-hidden="true"> · </span>}
          <button type="button" className="link" lang={l} aria-pressed={language === l} onClick={() => setLanguage(l)}>
            {t.language[l]}
          </button>
        </span>
      ))}
    </span>
  );
}
