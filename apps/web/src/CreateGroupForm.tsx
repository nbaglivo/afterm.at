import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { ApiError, type GroupInfo, api } from './api.ts';
import { useApprovals } from './approvals.tsx';
import { ApprovalStatus, useKeptFocus } from './ApprovalStatus.tsx';
import { Button } from './bits.tsx';
import { type Place, createdGroup } from './created-group.ts';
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
 * The new-group form. Once the group is created, it is approved on its host in a new tab, and this shows it
 * waiting until it is connected: then `onConnected` is called, and the form is back, empty. A group created
 * at this `place` but not finished, also before a reload, shows instead of the form: it is never created
 * again. `className` replaces its pink card look, as inside a tile. `note` goes above the button, and `back`
 * beside it.
 */
export function CreateGroupForm({ place, onConnected, className = 'card card-pink form-card', note, back }: {
  place: Place;
  onConnected?: (g: GroupInfo) => void;
  className?: string;
  note?: string;
  back?: ReactNode;
}) {
  const t = useT();
  const { of, create, cancel } = useApprovals();
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [edited, setEdited] = useState(false);
  const [domain, setDomain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // The group created here, waiting to be connected.
  const [group, setGroup] = useState<GroupInfo | null>(() => createdGroup.get(place));
  const approval = group ? of(group.did) : undefined;

  const nameField = useRef<HTMLInputElement>(null);
  const handleField = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLParagraphElement>(null);
  // The group shown when the focus was last placed: a new one takes it to its title.
  const shown = useRef(group?.did);
  const keep = useKeptFocus<HTMLDivElement>(`${group?.did}:${approval?.kind}`, () =>
    !group ? nameField.current : group.did !== shown.current ? title.current : null
  );
  useEffect(() => {
    shown.current = group?.did;
  });

  useEffect(() => {
    api.host().then((r) => setDomain(r.handleDomain), () => setDomain(''));
  }, []);

  const connected = approval?.kind === 'connected' ? approval.group : null;
  useEffect(() => {
    if (!connected) return;
    setGroup(null);
    onConnected?.(connected);
  }, [connected]);

  const startOver = () => {
    if (group) {
      // Let go of it: approving it later still connects it, but it is no longer waited for here.
      createdGroup.clear(group.did);
      cancel(group.did);
    }
    setGroup(null);
    setName('');
    setHandle('');
    setEdited(false);
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    const named = name.trim();
    setBusy(true);
    setError(null);
    // In the press itself, or the browser blocks the new tab.
    create(named, handle, place).then(
      (did) => {
        setBusy(false);
        setName('');
        setHandle('');
        setEdited(false);
        setGroup({ did, displayName: named });
      },
      (err) => {
        setError(err);
        setBusy(false);
        // The busy button lost the focus, or holds it disabled: it goes to what to change, unless the person
        // took it out of the form.
        const now = document.activeElement;
        if (now && now !== document.body && !form.current?.contains(now)) return;
        const code = err instanceof ApiError ? err.error : '';
        (code === 'HandleTaken' || code === 'InvalidHandle' ? handleField : nameField).current?.focus();
      }
    );
  }

  return (
    <div {...keep}>
      {group ? (
        <div className={className}>
          {/* Read out as it changes: how the group's approval goes. */}
          <div className="add-live" aria-live="polite">
            <p ref={title} tabIndex={-1} className="created-title">
              {t.newGroup.waitingTitle(group.displayName ?? '')}
            </p>
            <ApprovalStatus group={group} />
          </div>
          <div className="actions">
            <button type="button" className="btn btn-soft" onClick={startOver}>
              {t.welcome.back}
            </button>
          </div>
        </div>
      ) : (
        <form ref={form} onSubmit={submit} className={className} aria-label={t.common.newGroup}>
          <label className="field">
            <span className="field-label">{t.newGroup.name}</span>
            <input
              ref={nameField}
              className="input"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!edited) setHandle(labelFrom(e.target.value));
              }}
              placeholder={t.newGroup.namePlaceholder}
              maxLength={64}
              // Kept as it is sent: creating it clears it into the title.
              readOnly={busy}
              required
            />
          </label>
          <label className="field">
            <span className="field-label">{t.newGroup.handle}</span>
            <span className="input-with-suffix">
              <input
                ref={handleField}
                className="input"
                value={handle}
                onChange={(e) => {
                  setEdited(true);
                  setHandle(e.target.value.toLowerCase());
                }}
                placeholder={t.newGroup.handlePlaceholder}
                pattern="[a-z0-9]([a-z0-9\-]{0,61}[a-z0-9])?"
                title={t.newGroup.handleHint}
                readOnly={busy}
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
          {/* Read out when creating it fails; what was typed stays. */}
          <div className="form-live" aria-live="polite">
            {error !== null && (
              <p className="error">{errorText(t, error, { InvalidHandle: t.errors.InvalidGroupHandle })}</p>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
