import { useEffect, useRef, useState } from 'react';
import { Link, PageHead } from './bits.tsx';
import { groupName } from './names.ts';
import { paths } from './router.ts';
import { Row } from './Settings.tsx';
import { GroupGate, useGroup } from './useGroup.tsx';
import { useT } from './i18n/index.tsx';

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
