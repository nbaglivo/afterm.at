import { type FormEvent, useState } from 'react';
import { api, go } from './api.ts';

export function Login() {
  const [handle, setHandle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const failed = new URLSearchParams(location.search ?? '').get('error');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      go((await api.login(handle)).url);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <h1>Afterm.at</h1>
      <p>Share expenses with your friends. Your group keeps its own private ledger.</p>
      <form onSubmit={submit}>
        <label>
          Your handle
          <input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="alice.bsky.social" required />
        </label>
        <button disabled={busy}>Sign in</button>
      </form>
      {(error || failed) && <p className="error">{error ?? 'Signing in did not work. Try again.'}</p>}
    </main>
  );
}
