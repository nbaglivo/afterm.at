import { type FormEvent, useRef, useState } from 'react';
import { api, go } from './api.ts';
import { Drift, Footer } from './Flourish.tsx';

export function Login() {
  const [handle, setHandle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const column = useRef<HTMLElement>(null);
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
    <>
      <Drift around={column} />
      <main className="login" ref={column}>
        <span className="brand">
          Afterm<span>.at</span>
        </span>
        <section className="hero">
          <div className="hero-text">
            <p className="hero-kicker">Split the bill, keep the friends</p>
            <h1 className="display xl">Share expenses with your friends</h1>
            <p className="hero-kicker">Your group keeps its own private ledger.</p>
          </div>
        </section>
        <form onSubmit={submit} className="card panel panel-gap">
          <label className="field">
            <span className="field-label">Your handle</span>
            <input
              className="input"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="alice.bsky.social"
              required
            />
          </label>
          <div className="actions">
            <button className="btn btn-dark btn-lg" disabled={busy}>
              Sign in
            </button>
          </div>
          {(error || failed) && <p className="error">{error ?? 'Signing in did not work. Try again.'}</p>}
        </form>
        <Footer />
      </main>
    </>
  );
}
