import { type FormEvent, useRef, useState } from "react";
import { api, go } from "./api.ts";
import { Link } from "./bits.tsx";
import { Drift, Footer } from "./Flourish.tsx";
import { paths } from "./router.ts";

/** The signed-out page: sign in with a handle, or, at /signup, create an account. */
export function Login({ signup = false }: { signup?: boolean }) {
  const column = useRef<HTMLElement>(null);
  return (
    <>
      <Drift around={column} />
      <main className="login" ref={column}>
        <span className="brand">
          Afterm<span>.at</span>
          <span className="alpha">alpha</span>
        </span>
        <section className="hero">
          <div className="hero-text">
            <h1 className="display xl">Share expenses with your friends</h1>
          </div>
        </section>
        {signup ? <Signup /> : <SignIn />}
        <Footer />
      </main>
    </>
  );
}

function SignIn() {
  const [handle, setHandle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const failed = new URLSearchParams(location.search ?? "").get("error");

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
          <button className="btn btn-dark btn-lg" disabled={busy} aria-busy={busy || undefined}>
            {busy ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Signing in…
              </>
            ) : (
              "Sign in"
            )}
          </button>
        </div>
        {(error || failed) && (
          <p className="error">
            {error ?? "Signing in did not work. Try again."}
          </p>
        )}
      </form>
      <p className="login-switch">
        New here? <Link to={paths.signup}>Create an account</Link>
      </p>
    </>
  );
}

/** Providers that open account creation for apps (`prompt=create`). */
const PROVIDERS = [
  { name: "Bluesky", url: "https://bsky.social", where: "bsky.social" },
  {
    name: "Eurosky",
    url: "https://eurosky.social",
    where: "eurosky.social, based in the EU",
  },
];

function Signup() {
  const [other, setOther] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const busy = pending !== null;

  async function start(provider: string) {
    setPending(provider);
    setError(null);
    try {
      go((await api.signup(provider)).url);
    } catch (err) {
      setError((err as Error).message);
      setPending(null);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void start(other);
  }

  return (
    <>
      <section className="card panel signup">
        <div>
          <h2 className="signup-title">Create an account</h2>
          <p className="muted">
            Your account lives with a provider you pick, and works across AT
            Protocol apps. You can move it later.
          </p>
        </div>
        <div className="signup-providers">
          {PROVIDERS.map((p) => (
            <button
              key={p.url}
              type="button"
              className="btn btn-soft btn-lg signup-provider"
              disabled={busy}
              aria-busy={pending === p.url || undefined}
              onClick={() => start(p.url)}
            >
              <span>
                {pending === p.url && (
                  <span className="spinner" aria-hidden="true" />
                )}
                {p.name}
              </span>
              <span className="signup-where">{p.where}</span>
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="signup-other">
          <label className="field">
            <span className="field-label">Other provider</span>
            <input
              className="input"
              value={other}
              onChange={(e) => setOther(e.target.value)}
              placeholder="pds.example.com"
              required
            />
          </label>
          <button
            className="btn btn-dark btn-md"
            disabled={busy}
            aria-busy={pending === other || undefined}
          >
            {pending === other && (
              <span className="spinner" aria-hidden="true" />
            )}
            Create account
          </button>
        </form>
        {error && <p className="error">{error}</p>}
      </section>
      <p className="login-switch">
        Already have an account? <Link to={paths.home}>Sign in</Link>
      </p>
    </>
  );
}
