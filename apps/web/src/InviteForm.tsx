import { type FormEvent, useState } from 'react';
import { api } from './api.ts';
import { Button } from './bits.tsx';
import { errorText, useT } from './i18n/index.tsx';

export function InviteForm({ group }: { group: string }) {
  const t = useT();
  const [handle, setHandle] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const h = handle.trim().replace(/^@/, '');
    setBusy(true);
    try {
      await api.invite(group, h);
      setStatus({ ok: true, text: t.group.invited(h) });
      setHandle('');
    } catch (err) {
      setStatus({ ok: false, text: errorText(t, err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card invite-form" aria-label={t.group.inviteAria}>
      <label className="field grow">
        <span className="field-label">{t.group.inviteLabel}</span>
        <input className="input" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="bob.bsky.social" required />
      </label>
      <Button className="btn btn-dark btn-lg" busy={busy}>
        {t.group.invite}
      </Button>
      {status && <p className={`full ${status.ok ? 'ok' : 'error'}`}>{status.text}</p>}
    </form>
  );
}
