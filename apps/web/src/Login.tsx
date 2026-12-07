import { type CSSProperties, type FormEvent, type ReactNode, useState } from "react";
import { api, go } from "./api.ts";
import { Link } from "./bits.tsx";
import { Footer, HeroBubbles } from "./Flourish.tsx";
import { type IconName, iconParts } from "./icons.ts";
import { paths } from "./router.ts";

/** The signed-out page: what Afterm.at is, with sign-in, or, at /signup, account creation. */
export function Login({ signup = false }: { signup?: boolean }) {
  return (
    <main className="landing">
      <header className="landing-top">
        <span className="brand">
          Afterm<span>.at</span>
          <span className="alpha">alpha</span>
        </span>
        {signup ? (
          <Link to={paths.home} className="btn btn-soft btn-sm">Sign in</Link>
        ) : (
          <Link to={paths.signup} className="btn btn-soft btn-sm">Create an account</Link>
        )}
      </header>
      <section className="hero landing-hero">
        <HeroBubbles />
        {signup ? (
          <div className="hero-text landing-text">
            <h1 className="display huge">Create your account</h1>
            <p className="landing-lede">
              Pick a provider. Your account will work on Afterm.at, Bluesky and
              other apps built on the{" "}
              <a href="https://atproto.com" target="_blank" rel="noreferrer">AT Protocol</a>.
            </p>
            <p className="landing-note">
              Choosing one takes you to their site to create your account, then
              brings you back here signed in. You can switch your handle to your
              own domain later.
            </p>
          </div>
        ) : (
          <div className="hero-text landing-text">
            <h1 className="display huge">A simple way to share expenses with your group</h1>
            <p className="landing-lede">
              No ads. No usage limits. Your data stays yours, thanks to the{" "}
              <a href="https://atproto.com" target="_blank" rel="noreferrer">AT Protocol</a>.
            </p>
          </div>
        )}
        <div className="landing-form">{signup ? <Signup /> : <SignIn />}</div>
      </section>
      <ul className="promises">
        {PROMISES.map((p) => (
          <li key={p.title} className="promise">
            <span className="promise-icon" style={{ background: p.bg }}>
              <Icon name={p.icon} />
            </span>
            <h2 className="promise-title">{p.title}</h2>
            <p className="muted">{p.text}</p>
          </li>
        ))}
      </ul>
      <Footer />
    </main>
  );
}

const PROMISES: { icon: IconName; bg: string; title: string; text: ReactNode }[] = [
  {
    icon: "receipt",
    bg: "var(--pink)",
    title: "No ads",
    text: "Nothing to sell you, and nobody watching what you spend.",
  },
  {
    icon: "cart",
    bg: "var(--pos-bg)",
    title: "No usage limits",
    text: "As many groups, expenses and friends as you like. No daily caps.",
  },
  {
    icon: "home",
    bg: "var(--lav)",
    title: "Your data stays yours",
    text: (
      <>
        Your expenses live in your own account on the{" "}
        <a href="https://atproto.com" target="_blank" rel="noreferrer">AT Protocol</a>,
        and go wherever it goes.
      </>
    ),
  },
];

function Icon({ name }: { name: IconName }) {
  const { stroke, tint, body } = iconParts(name);
  return (
    <svg
      className="ic"
      viewBox="0 0 24 24"
      style={{ "--c": stroke, "--tint": tint } as CSSProperties}
      dangerouslySetInnerHTML={{ __html: body }}
    />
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
  );
}

/** Providers that open account creation for apps (`prompt=create`). */
const PROVIDERS = [
  { name: "Bluesky", url: "https://bsky.social", where: "bsky.social", logo: <BlueskyLogo /> },
  {
    name: "Eurosky",
    url: "https://eurosky.social",
    where: "eurosky.social, based in the EU",
    logo: <EuroskyLogo />,
  },
];

function BlueskyLogo() {
  return (
    <svg viewBox="0 0 600 530" aria-hidden="true">
      <path
        fill="#1185FE"
        d="M135.72 44.03C202.216 93.951 273.74 195.17 300 249.49c26.262-54.316 97.782-155.54 164.28-205.46C512.26 8.009 590-19.862 590 68.825c0 17.712-10.155 148.79-16.111 170.07-20.703 73.984-96.144 92.854-163.25 81.433 117.3 19.964 147.14 86.092 82.697 152.22-122.39 125.59-175.91-31.511-189.63-71.766-2.514-7.38-3.69-10.832-3.708-7.896-.017-2.936-1.193.516-3.707 7.896-13.714 40.255-67.233 197.36-189.63 71.766-64.444-66.128-34.605-132.26 82.697-152.22-67.108 11.421-142.55-7.45-163.25-81.433C20.15 217.613 9.997 86.535 9.997 68.825c0-88.687 77.742-60.816 125.72-24.795z"
      />
    </svg>
  );
}

function EuroskyLogo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#1A1A1A"
        d="M12 2.5c.25 6.1 3.4 9.25 9.5 9.5-6.1.25-9.25 3.4-9.5 9.5-.25-6.1-3.4-9.25-9.5-9.5 6.1-.25 9.25-3.4 9.5-9.5z"
      />
    </svg>
  );
}

function Signup() {
  const [other, setOther] = useState("");
  const [open, setOpen] = useState(false);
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
    <section className="card panel signup">
      <h2 className="field-label">Choose a provider</h2>
      <div className="signup-providers">
        {PROVIDERS.map((p) => (
          <button
            key={p.url}
            type="button"
            className="signup-provider"
            disabled={busy}
            aria-busy={pending === p.url || undefined}
            onClick={() => start(p.url)}
          >
            <span className="provider-logo">{p.logo}</span>
            <span className="provider-text">
              <span className="provider-name">{p.name}</span>
              <span className="signup-where">{p.where}</span>
            </span>
            {pending === p.url ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <span className="provider-go" aria-hidden="true">→</span>
            )}
          </button>
        ))}
        <button
          type="button"
          className="signup-provider"
          aria-expanded={open}
          aria-controls="other-provider"
          disabled={busy}
          onClick={() => setOpen(!open)}
        >
          <span className="provider-logo provider-other" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="8.5" />
              <path d="M3.5 12h17M12 3.5c2.4 2.4 3.4 5.2 3.4 8.5s-1 6.1-3.4 8.5c-2.4-2.4-3.4-5.2-3.4-8.5s1-6.1 3.4-8.5z" />
            </svg>
          </span>
          <span className="provider-text">
            <span className="provider-name">Other provider</span>
            <span className="signup-where">any AT Protocol host</span>
          </span>
          <span className="provider-go provider-chevron" aria-hidden="true">⌄</span>
        </button>
      </div>
      {open && (
        <form onSubmit={submit} className="signup-other" id="other-provider">
          <label className="field">
            <span className="field-label">Provider address</span>
            <input
              className="input"
              value={other}
              onChange={(e) => setOther(e.target.value)}
              placeholder="pds.example.com"
              autoFocus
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
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
