import { useEffect, useId, useState } from 'react';
import { type GroupInfo, type GroupSummary, api } from './api.ts';
import { Button, Link, PageHead } from './bits.tsx';
import { connecting, useConnect } from './connect.ts';
import { type TilesInitial, connectOptions } from './ConnectGroup.tsx';
import { FoundGroups } from './FoundGroups.tsx';
import { GroupTiles } from './GroupTiles.tsx';
import { DOT, monthStart, pick } from './look.ts';
import { groupName } from './names.ts';
import { paths } from './router.ts';
import { Bone } from './Skeleton.tsx';
import { errorText, useRedirectError, useT } from './i18n/index.tsx';

/** Where a group sign-in left the browser: `?connected=` or `?group=`. */
const BACK = ['connected', 'group'] as const;

/** Finding, starting and connecting groups, then the person's groups with their settings. */
export function ManageGroups() {
  const t = useT();
  const failed = useRedirectError(BACK);
  const [back] = useState(() => {
    const query = new URLSearchParams(location.search ?? '');
    return { connected: query.get('connected'), group: query.get('group'), tried: connecting.get() };
  });
  useEffect(connecting.clear, []);
  // A group sign-in that went wrong is told in the connect tile, not in a banner, when this tab started
  // it for that group; otherwise the banner names no group.
  const initial: TilesInitial | undefined =
    (failed === 'NotAMember' || failed === 'GroupSignIn' || failed === 'GroupNotReady') && back.group && back.group === back.tried
      ? { open: 'connect', error: failed, group: back.group }
      : undefined;
  const [groups, setGroups] = useState<GroupInfo[] | null>(null);
  const [summary, setSummary] = useState<GroupSummary[]>([]);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    api.groups().then((r) => setGroups(r.groups), setError);
    // Only for the number of people: without it, the rows leave that out.
    api.summary(monthStart()).then((r) => setSummary(r.groups), () => {});
  }, []);

  return (
    <div className="narrow stack">
      <PageHead crumbs={<><Link to={paths.home}>{t.common.overview}</Link> / {t.manage.title}</>} title={t.manage.title} />
      {failed && !initial && (
        <p className="card banner error" role="alert">
          {t.errors[failed]}
        </p>
      )}
      <FoundGroups />
      <GroupTiles groups={groups ?? []} initial={initial} />
      <section className="stack-sm">
        <h2 className="display md">{t.home.yourGroups}</h2>
        {error !== null ? (
          <p className="error" role="alert">
            {errorText(t, error)}
          </p>
        ) : groups === null ? (
          <RowsSkeleton />
        ) : groups.length === 0 ? (
          <p className="muted">{t.home.noGroups}</p>
        ) : (
          <GroupRows groups={groups} summary={summary} connected={back.connected} initial={initial} />
        )}
      </section>
    </div>
  );
}

/** A row per group; `connected` is the one that was just connected. */
function GroupRows({
  groups,
  summary,
  connected,
  initial
}: {
  groups: GroupInfo[];
  summary: GroupSummary[];
  connected: string | null;
  initial?: TilesInitial;
}) {
  const t = useT();
  const id = useId();
  const { busy, error, connect } = useConnect('groups');
  return (
    <>
      <ul className="card manage-list">
        {groups.map((g, i) => {
          const people = summary.find((s) => s.did === g.did)?.members;
          const action = { id: `${id}-action-${i}`, 'aria-labelledby': `${id}-action-${i} ${id}-name-${i}` };
          return (
            <li key={g.did} className={g.did === connected ? 'manage-row new card-rise' : 'manage-row'}>
              <span className="manage-swatch" style={{ background: pick(DOT, i) }} />
              <span className="group-preview-text">
                <strong id={`${id}-name-${i}`}>{groupName(g)}</strong>
                {people !== undefined && <span className="small-note">{t.home.people(people)}</span>}
                {g.did === connected && <span className="small-note ok">{t.found.connected}</span>}
              </span>
              {g.connected === false ? (
                <Button
                  type="button"
                  {...action}
                  className="btn btn-dark btn-sm"
                  busy={busy === g.did}
                  disabled={busy !== null}
                  onClick={() => connect(g.did, connectOptions(g.did, initial))}
                >
                  {t.tiles.connectButton}
                </Button>
              ) : (
                <Link {...action} to={paths.groupSettings(g.did)} className="btn btn-soft btn-sm">
                  {t.manage.settings}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {error !== null && (
        <p className="error" role="alert">
          {errorText(t, error)}
        </p>
      )}
    </>
  );
}

function RowsSkeleton() {
  const t = useT();
  return (
    <div className="card manage-list" aria-busy="true" aria-label={t.common.loadingGroups}>
      {[0, 1, 2].map((i) => (
        <div key={i} className="manage-row">
          <Bone w={40} h={40} r={14} />
          <Bone w={`${45 - i * 8}%`} />
        </div>
      ))}
    </div>
  );
}
