import { useEffect, useRef, useState } from 'react';
import { api, go } from './api.ts';
import { Button, Link, PageHead } from './bits.tsx';
import { groupName } from './names.ts';
import { paths } from './router.ts';
import { Row } from './Settings.tsx';
import { GroupGate, useGroup } from './useGroup.tsx';
import { errorText, useT } from './i18n/index.tsx';

export function GroupSettings({ group }: { group: string }) {
  const t = useT();
  const state = useGroup(group);
  return (
    <div className="narrow stack">
      <GroupGate group={group} state={state}>
        {(view) => (
          <>
            <PageHead
              crumbs={
                <>
                  <Link to={paths.group(group)}>{groupName(view.group)}</Link> / {t.group.settings}
                </>
              }
              title={t.group.settings}
            />
            <section className="card setting-rows">
              <Row icon="globe" tint="var(--lav)" title={t.groupSettings.didTitle} hint={t.groupSettings.didHint}>
                <div className="did-field">
                  <code className="did-code">{view.group.did}</code>
                  <CopyButton text={view.group.did} />
                </div>
              </Row>
              {view.manageUrl && (
                <Row icon="home" tint="var(--pos-bg)" title={t.groupSettings.manageTitle} hint={t.groupSettings.manageHint}>
                  <a className="btn btn-soft btn-sm" href={view.manageUrl} target="_blank" rel="noopener noreferrer">
                    {t.groupSettings.manage}
                  </a>
                </Row>
              )}
            </section>
            <LeaveGroup group={group} name={groupName(view.group)} />
          </>
        )}
      </GroupGate>
    </div>
  );
}

/** Copies the text, then says so for a moment. */
function CopyButton({ text }: { text: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = () =>
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 2000);
      },
      () => {}
    );
  return (
    <button type="button" className="btn btn-soft btn-sm" onClick={() => void copy()}>
      <span aria-live="polite">{copied ? t.groupSettings.copied : t.groupSettings.copy}</span>
    </button>
  );
}

/** Leaves the group on its host, after asking; a full load home so every list drops it. */
function LeaveGroup({ group, name }: { group: string; name: string }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const leave = () => {
    setError(null);
    setLeaving(true);
    api.leave(group).then(
      () => go(paths.home),
      (e) => {
        setError(e);
        setLeaving(false);
        setAsking(false);
      }
    );
  };
  return (
    <div className="actions">
      <Button className="btn btn-danger btn-sm" onClick={() => setAsking(true)}>
        {t.groupSettings.leave}
      </Button>
      {error !== null && <p className="error">{errorText(t, error)}</p>}
      {asking && <LeaveDialog name={name} busy={leaving} onCancel={() => setAsking(false)} onConfirm={leave} />}
    </div>
  );
}

/** A modal like the delete dialog: Escape and a click on the backdrop cancel, unless it is busy. */
function LeaveDialog({ name, busy, onCancel, onConfirm }: { name: string; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const cancel = () => {
    if (!busy) onCancel();
  };
  return (
    <dialog
      ref={ref}
      className="delete-dialog"
      aria-labelledby="leave-title"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
    >
      <div className="delete-top">
        <h2 className="display sm" id="leave-title">
          {t.groupSettings.leaveTitle(name)}
        </h2>
        <p className="muted">{t.groupSettings.leaveBody}</p>
      </div>
      <div className="delete-body">
        <div className="delete-actions">
          <Button className="btn btn-soft" autoFocus disabled={busy} onClick={onCancel}>
            {t.common.cancel}
          </Button>
          <Button className="btn btn-danger-solid" busy={busy} onClick={onConfirm}>
            {t.groupSettings.leaveConfirm}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
