import { useRef, useState } from 'react';
import { ApiError, api } from './api.ts';
import { PageHead } from './bits.tsx';
import { LANGUAGES, type Language, errorText, useI18n } from './i18n/index.tsx';

/**
 * The language switches at once, then is saved in the person's own repo. A
 * session from before the preferences permission can't save it: the language
 * stays for this visit, and signing in again grants the permission.
 */
export function Settings({ onSignOut }: { onSignOut: (keep: Language) => Promise<unknown> }) {
  const { t, language, setLanguage } = useI18n();
  const [status, setStatus] = useState<'saved' | 'signInAgain' | { failed: unknown } | null>(null);
  // Only the last choice's answer counts, when choices race.
  const latest = useRef(0);

  const choose = (next: Language) => {
    if (next === language) return;
    setLanguage(next);
    setStatus(null);
    const attempt = ++latest.current;
    api.setLanguage(next).then(
      () => attempt === latest.current && setStatus('saved'),
      (err) => {
        if (attempt !== latest.current) return;
        // The PDS refuses a session from before the preferences permission; signing in again grants it.
        const refused = err instanceof ApiError && (err.status === 401 || err.status === 403);
        setStatus(refused ? 'signInAgain' : { failed: err });
      }
    );
  };

  return (
    <div className="narrow stack">
      <PageHead crumbs={t.common.overview} title={t.shell.settings} />
      <section className="card panel panel-gap">
        <div role="group" aria-labelledby="language" className="stack-xs">
          <h2 id="language" className="field-label">
            {t.language.label}
          </h2>
          <div className="segmented">
            {LANGUAGES.map((l) => (
              <button key={l} type="button" lang={l} aria-pressed={language === l} onClick={() => choose(l)}>
                {t.language[l]}
              </button>
            ))}
          </div>
          <p className="small-note">{t.settings.languageHint}</p>
        </div>
        {status === 'saved' && (
          <p className="ok" role="status">
            {t.settings.saved}
          </p>
        )}
        {status !== null && typeof status === 'object' && (
          <p className="error" role="status">
            {errorText(t, status.failed)} {t.settings.visitOnly}
          </p>
        )}
        {status === 'signInAgain' && (
          <div className="stack-xs" role="status">
            <p>{t.settings.signInAgain}</p>
            <button type="button" className="btn btn-dark btn-md" onClick={() => void onSignOut(language)}>
              {t.settings.signInAgainButton}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
