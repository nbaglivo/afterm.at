import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { type From, api, go } from './api.ts';
import { Button } from './bits.tsx';
import { connecting, useShownAgain } from './connect.ts';
import { errorText, useT } from './i18n/index.tsx';

/** A handle label from a name: lowercase ASCII letters and digits, joined by single hyphens. */
export const labelFrom = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/, '');

/**
 * The new-group form. `className` replaces its pink card look, as inside a tile. `from` is where the
 * group's sign-in returns to; without it, a new group opens its own page. `note` goes above the button, and
 * `back` beside it.
 */
export function CreateGroupForm({ className = 'card card-pink form-card', from, note, back }: {
  className?: string;
  from?: From;
  note?: string;
  back?: ReactNode;
} = {}) {
  const t = useT();
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [edited, setEdited] = useState(false);
  const [domain, setDomain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useShownAgain(() => setBusy(false));

  useEffect(() => {
    api.host().then((r) => setDomain(r.handleDomain), () => setDomain(''));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { group, url } = await api.createGroup(name.trim(), handle, from);
      connecting.set(group);
      go(url);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={className} aria-label={t.common.newGroup}>
      <label className="field">
        <span className="field-label">{t.newGroup.name}</span>
        <input
          className="input"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (!edited) setHandle(labelFrom(e.target.value));
          }}
          placeholder={t.newGroup.namePlaceholder}
          maxLength={64}
          required
        />
      </label>
      <label className="field">
        <span className="field-label">{t.newGroup.handle}</span>
        <span className="input-with-suffix">
          <input
            className="input"
            value={handle}
            onChange={(e) => {
              setEdited(true);
              setHandle(e.target.value.toLowerCase());
            }}
            placeholder={t.newGroup.handlePlaceholder}
            pattern="[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?"
            title={t.newGroup.handleHint}
            required
          />
          {domain && <span className="suffix">{domain}</span>}
        </span>
      </label>
      {note && <p className="small-note">{note}</p>}
      <div className="actions">
        {back}
        <Button className="btn btn-dark btn-lg" busy={busy}>
          {t.newGroup.submit}
        </Button>
      </div>
      {error !== null && (
        <p className="error">{errorText(t, error, { InvalidHandle: t.errors.InvalidGroupHandle })}</p>
      )}
    </form>
  );
}
