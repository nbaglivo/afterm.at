import { type FormEvent, useState } from 'react';
import { api } from './api.ts';

export function InviteForm({ group }: { group: string }) {
  const [handle, setHandle] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const h = handle.trim().replace(/^@/, '');
    try {
      await api.invite(group, h);
      setStatus({ ok: true, text: `Invited @${h}. They join once they accept.` });
      setHandle('');
    } catch (err) {
      setStatus({ ok: false, text: (err as Error).message });
    }
  }

  return (
    <form onSubmit={submit} className="inline">
      <label>
        Invite by handle
        <input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="bob.bsky.social" required />
      </label>
      <button>Invite</button>
      {status && <p className={status.ok ? 'ok' : 'error'}>{status.text}</p>}
    </form>
  );
}
