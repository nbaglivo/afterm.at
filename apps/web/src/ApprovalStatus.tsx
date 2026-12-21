import { type FocusEvent, type MouseEvent, type RefObject, useEffect, useRef } from 'react';
import type { GroupInfo } from './api.ts';
import { type Problem, useApprovals } from './approvals.tsx';
import { Button } from './bits.tsx';
import { type Dict, errorText, useT } from './i18n/index.tsx';
import { groupName } from './names.ts';

type Group = GroupInfo & { host?: string };

/** What went wrong on the group's host, naming the group when it has a name: never its bare DID. */
function problemText(t: Dict, problem: Problem, group: Group): string {
  const name = group.displayName || group.handle ? groupName(group) : null;
  if (!name) return t.errors[problem];
  if (problem === 'NotAMember') return t.tiles.notMember(name);
  if (problem === 'GroupNotReady') return t.tiles.notReady(name);
  if (problem === 'GroupSignIn' && group.host) return t.tiles.unfinished(group.host, name);
  return t.errors[problem];
}

/**
 * Where a group being approved on its host stands: waiting, with Open again and Cancel; a button opening its
 * host again when the new tab isn't open; or what went wrong, with Try again. Nothing when it isn't tracked or is
 * connected. It has no live region: the caller has one that stays in place. `nameId` is the element naming
 * the group, which the buttons add to their names. `onAgain` is called when Open again or Try again starts
 * another try.
 */
export function ApprovalStatus({ group, nameId, onAgain }: { group: Group; nameId?: string; onAgain?: () => void }) {
  const t = useT();
  const { of, connect, cancel } = useApprovals();
  const approval = of(group.did);
  if (!approval || approval.kind === 'connected') return null;
  const again = () => {
    connect(group.did, group.host ? { host: group.host } : {});
    onAgain?.();
  };
  const named = (id: string) => ({ id, 'aria-labelledby': nameId ? `${id} ${nameId}` : undefined });
  const ids = `${nameId ?? group.did}-approval`;

  if (approval.kind === 'opening' || approval.kind === 'waiting') {
    return (
      <div className="approval">
        {approval.kind === 'waiting' && approval.blocked ? (
          <p className="small-note">
            {t.approval.blocked}{' '}
            {/* A fresh sign-in, as Open again: the one the blocked tab was given expires within minutes. */}
            <button type="button" className="inline-link" {...named(`${ids}-open`)} onClick={again}>
              {t.approval.openHost}
            </button>
          </p>
        ) : (
          <p className="approval-wait">
            <span className="spinner" aria-hidden="true" />
            {t.approval.waiting}
          </p>
        )}
        <div className="approval-actions">
          <Button type="button" className="btn btn-dark btn-sm" {...named(`${ids}-again`)} onClick={again}>
            {t.approval.openAgain}
          </Button>
          <Button type="button" className="btn btn-soft btn-sm" {...named(`${ids}-cancel`)} onClick={() => cancel(group.did)}>
            {t.approval.cancel}
          </Button>
        </div>
      </div>
    );
  }
  const text = approval.kind === 'failed' ? problemText(t, approval.problem, group) : errorText(t, approval.error);
  return (
    <div className="add-retry approval">
      <p className="error">{text}</p>
      {approval.kind === 'failed' && approval.problem === 'NotAMember' ? (
        // Trying again can't help: this only puts it away.
        <Button type="button" className="btn btn-soft btn-sm" {...named(`${ids}-cancel`)} onClick={() => cancel(group.did)}>
          {t.approval.cancel}
        </Button>
      ) : (
        <Button type="button" className="btn btn-dark btn-sm" {...named(`${ids}-retry`)} onClick={again}>
          {t.tiles.tryAgain}
        </Button>
      )}
    </div>
  );
}

/**
 * Keeps the focus in a place whose buttons change with `state`: when the button pressed or focused there is
 * gone, the focus goes to what took its place, or the place itself. A focus the person moved elsewhere stays.
 * Spread the returned props on the place, which needs tabIndex -1 if it has nothing else to focus. `target`
 * picks what takes the focus instead, when it answers something.
 */
export function useKeptFocus<T extends HTMLElement>(state: unknown, target?: () => HTMLElement | null): {
  ref: RefObject<T | null>;
  onClickCapture: (e: MouseEvent) => void;
  onFocus: () => void;
  onBlur: (e: FocusEvent) => void;
} {
  const ref = useRef<T>(null);
  // Safari doesn't focus a button that is clicked, so a press counts too.
  const pressed = useRef(false);
  const inside = useRef(false);
  useEffect(() => {
    const had = pressed.current || inside.current;
    pressed.current = false;
    const place = ref.current;
    const now = document.activeElement;
    if (!had || !place || (now && now !== document.body)) return;
    (target?.() ?? place.querySelector<HTMLElement>('button:not(:disabled), a[href]') ?? place).focus();
  }, [state]);
  return {
    ref,
    // Only a press on a button or link there: a click on its text is not one.
    onClickCapture: (e) => {
      if ((e.target as Element).closest('button, a[href]')) pressed.current = true;
    },
    onFocus: () => void (inside.current = true),
    onBlur: (e) => {
      const to = e.relatedTarget as Node | null;
      if (to) return void (inside.current = ref.current?.contains(to) ?? false);
      // Some browsers blur an element they remove: that one is gone, and the focus is still ours to give.
      const from = e.target;
      setTimeout(() => {
        if (from.isConnected) inside.current = false;
      });
    }
  };
}
