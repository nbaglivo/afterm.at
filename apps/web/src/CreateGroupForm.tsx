import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { type From, type GroupInfo, api, go } from './api.ts';
import { Button } from './bits.tsx';
import { connecting, createdGroup, useConnect, useShownAgain } from './connect.ts';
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
 * `back` beside it. Back from the host or after a reload, a group that was already created is connected,
 * never created again.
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
  // The group the server created, also kept here for when there is no storage.
  const created = useRef<GroupInfo | null>(null);
  const [unfinished, setUnfinished] = useState(() => createdGroup.get(from));
  const [focusName, setFocusName] = useState(false);
  useShownAgain(() => {
    setBusy(false);
    setUnfinished(createdGroup.get(from) ?? created.current);
  });
  const startOver = (focus: boolean) => {
    if (unfinished) createdGroup.clear(unfinished.did);
    created.current = null;
    setName('');
    setHandle('');
    setEdited(false);
    setBusy(false);
    setFocusName(focus);
    setUnfinished(null);
  };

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
      createdGroup.set(created.current, from);
      if (!url) return setUnfinished(created.current);
      connecting.set(group);
      go(url);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  if (unfinished) return <Unfinished group={unfinished} className={className} from={from} onLeave={startOver} />;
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
          autoFocus={focusName}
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
            pattern="[a-z0-9]([a-z0-9\-]{0,61}[a-z0-9])?"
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

/**
 * A group that was created but whose sign-in the person left: takes the form's place, and its focus.
 * `onLeave` brings the form back, empty, and says whether to focus it.
 */
function Unfinished({
  group,
  className,
  from,
  onLeave
}: {
  group: GroupInfo;
  className: string;
  from?: From;
  onLeave: (focus: boolean) => void;
}) {
  const t = useT();
  const told = useRef<HTMLDivElement>(null);
  const { busy, error, connect } = useConnect(from);
  useEffect(() => told.current?.focus(), []);
  // It may have been connected since, as from another tab: then there is nothing to finish.
  useEffect(() => {
    let gone = false;
    api.groups().then(
      ({ groups }) => {
        if (gone || !groups.some((g) => g.did === group.did && g.connected)) return;
        onLeave(told.current?.contains(document.activeElement) ?? false);
      },
      () => {}
    );
    return () => {
      gone = true;
    };
  }, [group.did]);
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
      <div className="actions">
        <button type="button" className="btn btn-soft" onClick={() => onLeave(true)}>
          {t.welcome.back}
        </button>
      </div>
    </div>
  );
}
