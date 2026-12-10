import { useState } from 'react';
import { ApiError, type Confirmation, api, go } from './api.ts';
import { Button } from './bits.tsx';
import { shortName } from './look.ts';
import { errorText, useI18n } from './i18n/index.tsx';

type Mine = NonNullable<Confirmation['mine']>;

export const isConsent = (e: unknown) => e instanceof ApiError && e.error === 'ConsentRequired';

/**
 * Sends the person to the OAuth page that grants the permission, then back. Without a handle it signs in
 * as whoever is signed in now: their handle, or their DID when they have none.
 */
export function ConsentNotice({ handle }: { handle?: string }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <div className="card notice" role="status">
      <p>{t.settings.consentText}</p>
      <Button
        className="btn btn-dark btn-md"
        busy={busy}
        onClick={() => {
          setBusy(true);
          const who = handle ? Promise.resolve(handle) : api.me().then((me) => me.handle || me.did);
          who.then(api.login).then(
            (r) => go(r.url),
            (e) => {
              setError(e);
              setBusy(false);
            }
          );
        }}
      >
        {t.settings.consentButton}
      </Button>
      {error !== null && <p className="error">{errorText(t, error)}</p>}
    </div>
  );
}

/** Confirms or acknowledges an item, then reloads the group; a stale version also reloads. */
export function useConfirm(group: string, reload: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const confirm = (uri: string, cid: string) => {
    setBusy(uri);
    setError(null);
    api.confirm(group, uri, cid).then(
      () => {
        setBusy(null);
        reload();
      },
      (e) => {
        setBusy(null);
        if (e instanceof ApiError && e.error === 'Changed') reload();
        else setError(e);
      }
    );
  };
  return { busy, error, confirm };
}

export function StatusBadge({ mine }: { mine: Mine }) {
  const { t } = useI18n();
  return <span className={`badge badge-${mine}`}>{t.ledger.status[mine]}</span>;
}

export function ConfirmButton({ mine, busy, onClick }: { mine: Mine; busy: boolean; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <Button className="btn btn-soft btn-sm" busy={busy} onClick={onClick}>
      {mine === 'removed' ? t.ledger.acknowledge : t.ledger.confirm}
    </Button>
  );
}

export function Waiting({ dids, people, me }: { dids: string[]; people: Record<string, string | null>; me: string }) {
  const { t } = useI18n();
  if (dids.length === 0) return null;
  return <p className="small-note">{t.ledger.waitingOn(dids.map((d) => shortName(d, people, me, t.common.you)).join(', '))}</p>;
}
