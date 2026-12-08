import { type FormEvent, useState } from 'react';
import { api } from './api.ts';
import { Button } from './bits.tsx';

export function InviteForm({ group }: { group: string }) {
  const [handle, setHandle] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const h = handle.trim().replace(/^@/, '');
    setBusy(true);
    try {
      await api.invite(group, h);
      setStatus({ ok: true, text: `Invited @${h}. They join once they accept.` });
      setHandle('');
    } catch (err) {
      setStatus({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card invite-form" aria-label="Invite">
      <label className="field grow">
        <span className="field-label">Invite by handle</span>
        <input className="input" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="bob.bsky.social" required />
      </label>
      <Button className="btn btn-dark btn-lg" busy={busy}>
        Invite
      </Button>
      {status && <p className={`full ${status.ok ? 'ok' : 'error'}`}>{status.text}</p>}
    </form>
  );
}
