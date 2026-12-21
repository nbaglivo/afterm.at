import { type ReactNode, useId, useState } from 'react';
import type { GroupInfo } from './api.ts';
import { Fold } from './bits.tsx';
import { ConnectGroup } from './ConnectGroup.tsx';
import { createdGroup } from './created-group.ts';
import { CreateGroupForm } from './CreateGroupForm.tsx';
import { useT } from './i18n/index.tsx';

type Kind = 'create' | 'connect';

/**
 * Two tiles side by side: start a new group, or connect one. Opening one folds the other away. A group
 * created here but not finished opens the first; once it connects, the tile folds with a new form inside,
 * and `onCreated` is called.
 */
export function GroupTiles({ groups, onCreated }: { groups: GroupInfo[]; onCreated?: (g: GroupInfo) => void }) {
  const t = useT();
  const [open, setOpen] = useState<Kind | null>(() => (createdGroup.get('groups') ? 'create' : null));
  const [made, setMade] = useState(0);
  const toggle = (kind: Kind) => setOpen((o) => (o === kind ? null : kind));
  const created = (g: GroupInfo) => {
    setOpen((o) => (o === 'create' ? null : o));
    setMade((n) => n + 1);
    onCreated?.(g);
  };
  return (
    <div className="tiles-row">
      <Tile label={t.tiles.start} tone="var(--pink)" open={open === 'create'} gone={open === 'connect'} onToggle={() => toggle('create')}>
        <CreateGroupForm key={made} className="add-form" place="groups" onConnected={created} />
      </Tile>
      <Tile label={t.tiles.connect} hint={t.tiles.connectHint} tone="var(--lav)" open={open === 'connect'} gone={open === 'create'} onToggle={() => toggle('connect')}>
        <ConnectGroup groups={groups} offerOpen />
      </Tile>
    </div>
  );
}

function Tile({
  label,
  hint,
  tone,
  open,
  gone,
  onToggle,
  children
}: {
  label: string;
  hint?: string;
  tone: string;
  open: boolean;
  gone: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const id = useId();
  // The body mounts the first time the tile opens, then stays, so it can fold away.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  return (
    <div className={gone ? 'add-slot gone' : 'add-slot'} inert={gone}>
      <div className={open ? 'add-tile open' : 'add-tile'}>
        <button
          type="button"
          className="add-head"
          aria-expanded={open}
          aria-controls={id}
          aria-labelledby={`${id}-label`}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onClick={onToggle}
        >
          <span className="add-ic" style={{ background: tone }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </span>
          <span className="add-label">
            <strong id={`${id}-label`}>{label}</strong>
            {hint && (
              <span id={`${id}-hint`} className="add-hint">
                {hint}
              </span>
            )}
          </span>
        </button>
        <Fold id={id} open={open}>
          <div className="add-body">{mounted && children}</div>
        </Fold>
      </div>
    </div>
  );
}
