import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { type From, type GroupInfo, api, go } from './api.ts';
import { Button } from './bits.tsx';
import { connecting, useConnect, useShownAgain } from './connect.ts';
import { SignInProblem } from './ConnectGroup.tsx';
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
 * `back` beside it. Back from the host, a group that was already created is connected, never created again.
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
  // The group the server created, and then what to connect once the page is shown again.
  const created = useRef<GroupInfo | null>(null);
  const [unfinished, setUnfinished] = useState<GroupInfo | null>(null);
  useShownAgain(() => {
    setBusy(false);
    setUnfinished(created.current);
  });

  useEffect(() => {
    api.host().then((r) => setDomain(r.handleDomain), () => setDomain(''));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { group, url } = await api.createGroup(name.trim(), handle, from);
      created.current = { did: group, displayName: name.trim() };
      if (!url) return setUnfinished(created.current);
      connecting.set(group);
      go(url);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  if (unfinished) return <Unfinished group={unfinished} className={className} from={from} back={back} />;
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

/** A group that was created but whose sign-in the person left: takes the form's place, and its focus. */
function Unfinished({ group, className, from, back }: { group: GroupInfo; className: string; from?: From; back?: ReactNode }) {
  const t = useT();
  const told = useRef<HTMLDivElement>(null);
  const { busy, error, connect } = useConnect(from);
  useEffect(() => told.current?.focus(), []);
  return (
    <div className={className}>
      <div ref={told} tabIndex={-1} className="add-live unfinished" aria-live="polite">
        <SignInProblem
          error="GroupNotReady"
          group={group}
          busy={busy !== null}
          onRetry={() => connect(group.did, { setup: true })}
        />
        {error !== null && <p className="error">{errorText(t, error)}</p>}
      </div>
      {back && <div className="actions">{back}</div>}
    </div>
  );
}
