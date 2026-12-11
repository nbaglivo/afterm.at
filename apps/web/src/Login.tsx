import { type FormEvent, useState } from "react";
import { api, go } from "./api.ts";
import { Button, Icon, Link } from "./bits.tsx";
import { Footer, HeroBubbles } from "./Flourish.tsx";
import { HandleInput } from "./HandleInput.tsx";
import { LANGUAGES, errorText, useI18n, useRedirectError, useT } from "./i18n/index.tsx";
import { Wordmark } from "./Wordmark.tsx";
import type { IconName } from "./icons.ts";
import { paths } from "./router.ts";

/** The signed-out page: what Afterm.at is, with sign-in, or, at /signup, account creation. */
export function Login({ signup = false, returnTo }: { signup?: boolean; returnTo?: string }) {
  const t = useT();
  const failed = useRedirectError();
  const atproto = <a href="https://atproto.com" target="_blank" rel="noreferrer">AT Protocol</a>;
  return (
    <main className="landing">
      <header className="landing-top">
        <span className="brand">
          <Wordmark melted={false} intro />
          <span className="alpha">alpha</span>
        </span>
        <span className="landing-top-actions">
          <LanguageSwitch />
          {signup ? (
            <Link to={paths.home} className="btn btn-soft btn-sm">{t.login.signIn}</Link>
          ) : (
            <Link to={paths.signup} className="btn btn-soft btn-sm">{t.login.createAccount}</Link>
          )}
        </span>
      </header>
      {failed && (
        <p className="card banner error" role="alert">
          {t.errors[failed]}
        </p>
      )}
      <section className="hero landing-hero">
        <HeroBubbles />
        {signup ? (
          <div className="hero-text landing-text">
            <h1 className="display huge">{t.login.createTitle}</h1>
            <p className="landing-lede">
              {t.login.createLede.before}
              {atproto}
              {t.login.createLede.after}
            </p>
            <p className="landing-note">{t.login.createNote}</p>
          </div>
        ) : (
          <div className="hero-text landing-text">
            <h1 className="display huge">{t.login.title}</h1>
            <p className="landing-lede">
              {t.login.lede.before}
              {atproto}
              {t.login.lede.after}
            </p>
          </div>
        )}
        <div className="landing-form">{signup ? <Signup /> : <SignIn returnTo={returnTo} />}</div>
      </section>
      <ul className="promises">
        {PROMISES.map((p) => {
          const promise = t.login.promises[p.key];
          return (
            <li key={p.key} className="promise">
              <span className="promise-icon" style={{ background: p.bg }}>
                <Icon name={p.icon} />
              </span>
              <h2 className="promise-title">{promise.title}</h2>
              <p className="muted">
                {"text" in promise ? (
                  promise.text
                ) : (
                  <>
                    {promise.before}
                    {atproto}
                    {promise.after}
                  </>
                )}
                {p.key === "assistants" && (
                  <>
                    {" "}
                    <Link to={paths.assistants}>{t.assistants.linkLabel} →</Link>
                  </>
                )}
              </p>
            </li>
          );
        })}
      </ul>
      <Footer />
    </main>
  );
}

const PROMISES: { key: "noAds" | "noLimits" | "yours" | "assistants"; icon: IconName; bg: string }[] = [
  { key: "noAds", icon: "receipt", bg: "var(--pink)" },
  { key: "noLimits", icon: "cart", bg: "var(--pos-bg)" },
  { key: "yours", icon: "home", bg: "var(--lav)" },
  { key: "assistants", icon: "person", bg: "var(--neg-bg)" },
];

/** English · Español, for this visit only: nothing is saved, so a reload goes back to the browser's language. */
export function LanguageSwitch() {
  const { t, language, setLanguage } = useI18n();
  return (
    <span className="lang-switch" role="group" aria-label={t.language.label}>
      {LANGUAGES.map((l, i) => (
        <span key={l}>
          {i > 0 && <span aria-hidden="true"> · </span>}
          <button type="button" className="link" lang={l} aria-pressed={language === l} onClick={() => setLanguage(l)}>
            {t.language[l]}
          </button>
        </span>
      ))}
    </span>
  );
}

function SignIn({ returnTo }: { returnTo?: string }) {
  const t = useT();
  const [handle, setHandle] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      go((await api.login(handle, returnTo)).url);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
      <form onSubmit={submit} className="card panel panel-gap">
        <label className="field">
          <span className="field-label">{t.login.handle}</span>
          <HandleInput value={handle} onChange={setHandle} placeholder="alice.bsky.social" />
        </label>
        <div className="actions">
          <Button className="btn btn-dark btn-lg" busy={busy}>
            {t.login.signIn}
          </Button>
        </div>
        {error !== null && <p className="error">{errorText(t, error)}</p>}
      </form>
  );
}

/** Providers that open account creation for apps (`prompt=create`). */
const PROVIDERS = [
  { name: "Bluesky", url: "https://bsky.social", where: () => "bsky.social", logo: <BlueskyLogo /> },
  {
    name: "Eurosky",
    url: "https://eurosky.social",
    where: (t: ReturnType<typeof useT>) => t.login.euroskyWhere,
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
  const t = useT();
  const [other, setOther] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState<string | null>(null);
  const busy = pending !== null;

  async function start(provider: string) {
    setPending(provider);
    setError(null);
    try {
      go((await api.signup(provider)).url);
    } catch (err) {
      setError(err);
      setPending(null);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void start(other);
  }

  return (
    <section className="card panel signup">
      <h2 className="field-label">{t.login.chooseProvider}</h2>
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
              <span className="signup-where">{p.where(t)}</span>
            </span>
            <span className="provider-go provider-roll" aria-hidden="true">
              <span className="btn-face">→</span>
              <span className="btn-loader">
                <span className="spinner" />
              </span>
            </span>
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
            <span className="provider-name">{t.login.otherProvider}</span>
            <span className="signup-where">{t.login.otherWhere}</span>
          </span>
          <span className="provider-go provider-chevron" aria-hidden="true">⌄</span>
        </button>
      </div>
      {open && (
        <form onSubmit={submit} className="signup-other" id="other-provider">
          <label className="field">
            <span className="field-label">{t.login.providerAddress}</span>
            <input
              className="input"
              value={other}
              onChange={(e) => setOther(e.target.value)}
              placeholder="pds.example.com"
              autoFocus
              required
            />
          </label>
          <Button
            className="btn btn-dark btn-md"
            disabled={busy}
            busy={pending === other}
          >
            {t.login.createButton}
          </Button>
        </form>
      )}
      {error !== null && <p className="error">{errorText(t, error)}</p>}
    </section>
  );
}
