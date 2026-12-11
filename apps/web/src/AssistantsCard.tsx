import { useEffect, useState } from 'react';
import { api } from './api.ts';
import { Link } from './bits.tsx';
import { useT } from './i18n/index.tsx';
import { paths } from './router.ts';

const KEY = 'afterm.assistantsCard';

function dismissed(): boolean {
  try {
    return localStorage.getItem(KEY) === 'dismissed';
  } catch {
    return false;
  }
}

/**
 * Tells people they can add expenses from ChatGPT or Claude. Shown only once
 * we know no assistant is connected, and gone for good once dismissed here.
 */
export function AssistantsCard() {
  const t = useT();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (dismissed()) return;
    let alive = true;
    api.connections().then(
      (r) => alive && setShow(r.connections.length === 0),
      () => {}
    );
    return () => {
      alive = false;
    };
  }, []);

  if (!show) return null;
  const dismiss = () => {
    setShow(false);
    try {
      localStorage.setItem(KEY, 'dismissed');
    } catch {
      // Private mode or full storage: hidden for this visit only.
    }
  };
  return (
    <section className="card assistants-card" aria-labelledby="assistants-card-title">
      <div>
        <h2 id="assistants-card-title" className="setting-title">
          {t.home.assistantsCard.title}
        </h2>
        <p className="small-note">{t.home.assistantsCard.text}</p>
      </div>
      <Link to={paths.assistants} className="btn btn-soft btn-sm">
        {t.assistants.linkLabel}
      </Link>
      <button type="button" className="assistants-card-close" aria-label={t.home.assistantsCard.dismiss} onClick={dismiss}>
        ×
      </button>
    </section>
  );
}
