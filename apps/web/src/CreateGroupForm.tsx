import { type FormEvent, useEffect, useState } from 'react';
import { api, go } from './api.ts';
import { Button } from './bits.tsx';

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

export function CreateGroupForm() {
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [edited, setEdited] = useState(false);
  const [domain, setDomain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.host().then((r) => setDomain(r.handleDomain), () => setDomain(''));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      go((await api.createGroup(name.trim(), handle)).url);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card card-pink form-card" aria-label="New group">
      <label className="field">
        <span className="field-label">Group name</span>
        <input
          className="input"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (!edited) setHandle(labelFrom(e.target.value));
          }}
          placeholder="Ski trip"
          maxLength={64}
          required
        />
      </label>
      <label className="field">
        <span className="field-label">Handle</span>
        <span className="input-with-suffix">
          <input
            className="input"
            value={handle}
            onChange={(e) => {
              setEdited(true);
              setHandle(e.target.value.toLowerCase());
            }}
            placeholder="ski-trip"
            pattern="[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?"
            title="Lowercase letters, digits and hyphens"
            required
          />
          {domain && <span className="suffix">{domain}</span>}
        </span>
      </label>
      <div className="actions">
        <Button className="btn btn-dark btn-lg" busy={busy}>
          Create a group
        </Button>
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  );
}
