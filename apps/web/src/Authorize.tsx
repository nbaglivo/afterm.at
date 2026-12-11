import { useEffect, useState } from 'react';
import { type AuthRequest, ApiError, api, go } from './api.ts';
import { Button } from './bits.tsx';
import { errorText, useT } from './i18n/index.tsx';
import { Wordmark } from './Wordmark.tsx';

/** Where an assistant asks to connect: plain and centred, outside the app shell. */
export function Authorize({ request }: { request: string }) {
  const t = useT();
  const [info, setInfo] = useState<AuthRequest | 'expired' | null>(null);
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!request) return setInfo('expired');
    api.authRequest(request).then(setInfo, (err) => {
      if (err instanceof ApiError && err.status === 404) setInfo('expired');
      else setError(err);
    });
  }, [request]);

  async function decide(action: 'approve' | 'deny') {
    setBusy(action);
    setError(null);
    try {
      const { redirect } = await (action === 'approve' ? api.approveRequest(request) : api.denyRequest(request));
      go(redirect);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setInfo('expired');
      else setError(err);
      setBusy(null);
    }
  }

  const a = t.authorize;
  return (
    <main className="landing">
      <header className="landing-top">
        <span className="brand">
          <Wordmark melted={false} />
        </span>
      </header>
      <section className="card panel panel-gap" style={{ maxWidth: 520, margin: '0 auto', width: '100%' }}>
        {info === 'expired' && <p role="alert">{a.expired}</p>}
        {info === null && error !== null && <p className="error">{errorText(t, error)}</p>}
        {info !== null && info !== 'expired' && (
          <>
            {info.client.kind === 'cimd' && info.client.domain ? (
              <>
                <h1 className="display">{a.title(info.client.name)}</h1>
                <p className="muted">{a.verified(info.client.name, info.client.domain)}</p>
                {info.client.redirectHost === info.client.domain ? (
                  <p>
                    {a.sendsTo.before}
                    <strong>{info.client.redirectHost}</strong>
                    {a.sendsTo.after}
                  </p>
                ) : (
                  <div
                    role="note"
                    className="card card-pink"
                    style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 6 }}
                  >
                    <strong>{a.otherSite(info.client.domain)}</strong>
                    <span>
                      {a.sendsTo.before}
                      <strong>{info.client.redirectHost}</strong>
                      {a.sendsTo.after}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <>
                <h1 className="display">{a.titleUnverified}</h1>
                <div
                  role="note"
                  className="card card-pink"
                  style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 6 }}
                >
                  <strong>{a.unverifiedNote}</strong>
                  <span>{a.calledBy(info.client.name)}</span>
                  <span>
                    {a.sendsTo.before}
                    <strong>{info.client.redirectHost}</strong>
                    {a.sendsTo.after}
                  </span>
                </div>
              </>
            )}
            <div>
              <p>{a.can}</p>
              <ul>
                <li>{a.seeGroups}</li>
                <li>{a.addExpenses}</li>
              </ul>
            </div>
            <div className="actions">
              <Button className="btn btn-dark btn-lg" busy={busy === 'approve'} disabled={busy !== null} onClick={() => decide('approve')}>
                {a.allow}
              </Button>
              <Button className="btn btn-soft btn-lg" busy={busy === 'deny'} disabled={busy !== null} onClick={() => decide('deny')}>
                {a.deny}
              </Button>
            </div>
            {error !== null && <p className="error">{errorText(t, error)}</p>}
          </>
        )}
      </section>
    </main>
  );
}
