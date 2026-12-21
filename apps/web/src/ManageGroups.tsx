import { useEffect, useId, useRef, useState } from 'react';
import { type GroupInfo, type GroupSummary, api } from './api.ts';
import { useApprovals } from './approvals.tsx';
import { ApprovalStatus, useKeptFocus } from './ApprovalStatus.tsx';
import { Button, Link, PageHead } from './bits.tsx';
import { FoundGroups } from './FoundGroups.tsx';
import { GroupTiles } from './GroupTiles.tsx';
import { DOT, monthStart, pick } from './look.ts';
import { animationsOn } from './motion.ts';
import { groupName } from './names.ts';
import { paths } from './router.ts';
import { Bone } from './Skeleton.tsx';
import { errorText, useT } from './i18n/index.tsx';

/** Finding, starting and connecting groups, then the person's groups with their settings. */
export function ManageGroups() {
  const t = useT();
  const { revision } = useApprovals();
  const [groups, setGroups] = useState<GroupInfo[] | null>(null);
  const [summary, setSummary] = useState<GroupSummary[]>([]);
  const [error, setError] = useState<unknown>(null);
  // The group just started in the tile: its row is brought into view.
  const [made, setMade] = useState<string | null>(null);

  // Again when a group connects, keeping what shows until the answer comes.
  useEffect(() => {
    api.groups().then((r) => {
      setGroups(r.groups);
      setError(null);
    }, setError);
    // Only for the number of people: without it, the rows leave that out.
    api.summary(monthStart()).then((r) => setSummary(r.groups), () => {});
  }, [revision]);

  return (
    <div className="narrow stack">
      <PageHead crumbs={<><Link to={paths.home}>{t.common.overview}</Link> / {t.manage.title}</>} title={t.manage.title} />
      <FoundGroups />
      <GroupTiles groups={groups ?? []} onCreated={(g) => setMade(g.did)} />
      <section className="stack-sm">
        <h2 className="display md">{t.home.yourGroups}</h2>
        {error !== null && groups === null ? (
          <p className="error" role="alert">
            {errorText(t, error)}
          </p>
        ) : groups === null ? (
          <RowsSkeleton />
        ) : groups.length === 0 ? (
          <p className="muted">{t.home.noGroups}</p>
        ) : (
          <ul className="card manage-list">
            {groups.map((g, i) => (
              <GroupRow
                key={g.did}
                group={g}
                index={i}
                people={summary.find((s) => s.did === g.did)?.members}
                reveal={made === g.did}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/**
 * A group with its settings, or Connect and how its approval goes. One connected here is marked in place; one
 * to `reveal` is scrolled to and takes the focus, as soon as it shows.
 */
function GroupRow({ group: g, index, people, reveal }: { group: GroupInfo; index: number; people?: number; reveal?: boolean }) {
  const t = useT();
  const id = useId();
  const { of, connect } = useApprovals();
  const approval = of(g.did)?.kind;
  const keep = useKeptFocus<HTMLLIElement>(approval);
  const isNew = approval === 'connected';
  const revealed = useRef(false);
  useEffect(() => {
    const row = keep.ref.current;
    if (!reveal || revealed.current || !row) return;
    revealed.current = true;
    row.scrollIntoView({ block: 'center', behavior: animationsOn() ? 'smooth' : 'auto' });
    row.focus({ preventScroll: true });
  }, [reveal]);
  const action = { id: `${id}-action`, 'aria-labelledby': `${id}-action ${id}-name` };
  return (
    <li {...keep} tabIndex={-1} className={isNew ? 'manage-row approval-row new' : 'manage-row approval-row'}>
      <span className="manage-swatch" style={{ background: pick(DOT, index) }} />
      <span className="group-preview-text">
        <strong id={`${id}-name`}>{groupName(g)}</strong>
        {people !== undefined && <span className="small-note">{t.home.people(people)}</span>}
      </span>
      {isNew || (g.connected !== false && !approval) ? (
        <Link {...action} to={paths.groupSettings(g.did)} className="btn btn-soft btn-sm">
          {t.manage.settings}
        </Link>
      ) : (
        !approval && (
          <Button
            type="button"
            {...action}
            className="btn btn-dark btn-sm"
            // In the press itself, or the browser blocks the new tab.
            onClick={() => connect(g.did)}
          >
            {t.tiles.connectButton}
          </Button>
        )
      )}
      {/* Read out as it changes: how its approval goes, and that it connected. */}
      <div className="approval-slot" aria-live="polite">
        {isNew && <span className="small-note ok">{t.found.connected}</span>}
        <ApprovalStatus group={g} nameId={`${id}-name`} />
      </div>
    </li>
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
