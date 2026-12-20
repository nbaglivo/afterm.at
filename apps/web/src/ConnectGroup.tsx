import { useEffect, useId, useRef, useState } from 'react';
import { ApiError, type GroupInfo, type GroupLookup, api } from './api.ts';
import { type Approval, useApprovals } from './approvals.tsx';
import { ApprovalStatus, useKeptFocus } from './ApprovalStatus.tsx';
import { Avatar, Button, Fold, Link } from './bits.tsx';
import { createdGroup } from './created-group.ts';
import { groupName } from './names.ts';
import { paths } from './router.ts';
import { type RedirectError, errorText, useT } from './i18n/index.tsx';

const WAIT_MS = 400;
const MIN_LENGTH = 3;

/** A group's row while it is looked for. */
function PreviewSkeleton({ label }: { label: string }) {
  return (
    <div className="group-preview-skeleton">
      <span className="visually-hidden">{label}</span>
      <span className="sk sk-avatar" aria-hidden="true" />
      <span className="sk-lines" aria-hidden="true">
        <span className="sk sk-line" />
        <span className="sk sk-line short" />
      </span>
    </div>
  );
}

export type Problem = 'NotAMember' | 'GroupSignIn' | 'GroupNotReady';

/** The connect form for a sign-in that went wrong, if it is known for which group. */
export const connectInitial = (
  error: RedirectError | null | undefined,
  group: string | undefined
): { open: 'connect'; error: Problem; group: string } | undefined =>
  group && (error === 'NotAMember' || error === 'GroupSignIn' || error === 'GroupNotReady')
    ? { open: 'connect', error, group }
    : undefined;

/**
 * How to connect a group: one that was created but not ready is also set up, however it is picked, and
 * never created again.
 */
export const connectOptions = (group: string, initial?: { open?: 'connect'; error?: RedirectError; group?: string }): { setup?: true } =>
  initial?.error === 'GroupNotReady' && initial.group === group ? { setup: true } : {};

/**
 * Looks a group up by its handle, DID or link, shows it, and connects it in a new tab, telling how that goes
 * under it. `groups` are the person's, to tell one already connected. `offerOpen`: whether a group connected
 * can be opened, which leaves the page. `onConnected` is called once for each group connected here.
 */
export function ConnectGroup({
  groups,
  offerOpen = false,
  onConnected
}: {
  groups: GroupInfo[];
  offerOpen?: boolean;
  onConnected?: (g: GroupInfo) => void;
}) {
  const t = useT();
  const id = useId();
  const [input, setInput] = useState('');
  const [found, setFound] = useState<GroupLookup | null>(null);
  // The last preview, kept while it folds away.
  const [shown, setShown] = useState<GroupLookup | null>(null);
  const [problem, setProblem] = useState<{ error: unknown; input: string } | null>(null);
  const [looking, setLooking] = useState(false);
  const { of, connect } = useApprovals();
  const [homeDomain, setHomeDomain] = useState('');
  // Only the latest lookup's answer counts.
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const approval = found ? of(found.did) : undefined;
  const keep = useKeptFocus<HTMLDivElement>(approval?.kind);

  const show = (g: GroupLookup | null) => {
    setFound(g);
    if (g) setShown(g);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    api.host().then((r) => setHomeDomain(r.handleDomain.replace(/^\./, '')), () => setHomeDomain(''));
  }, []);

  // Told once for each group, also when the approvals are read again.
  const told = useRef(new Set<string>());
  const connected = approval?.kind === 'connected' ? approval.group : null;
  useEffect(() => {
    if (!connected || told.current.has(connected.did)) return;
    told.current.add(connected.did);
    onConnected?.(connected);
  }, [connected]);

  const change = (value: string) => {
    setInput(value);
    setProblem(null);
    setLooking(false);
    show(null);
    clearTimeout(timer.current);
    const n = ++seq.current;
    const q = value.trim();
    if (q.length < MIN_LENGTH) return;
    timer.current = setTimeout(() => {
      setLooking(true);
      api.lookupGroup(q).then(
        (g) => {
          if (n !== seq.current) return;
          setLooking(false);
          show(g);
        },
        (error) => {
          if (n !== seq.current) return;
          setLooking(false);
          setProblem({ error, input: q });
        }
      );
    }, WAIT_MS);
  };

  // Finishing a new group writes its first setup to it.
  const settingUp = found !== null && createdGroup.find(found.did) !== undefined;
  const listed = (g: GroupLookup) => g.connected || groups.some((x) => x.did === g.did && x.connected === true);

  return (
    <>
      {homeDomain && <p className="small-note">{t.tiles.automatic(homeDomain)}</p>}
      <label className="field">
        <span className="field-label">{t.tiles.input}</span>
        <input
          className="input"
          value={input}
          onChange={(e) => change(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
      </label>
      {/* Read out as it changes: the lookup, the preview, how its approval goes and what went wrong. */}
      <div className="add-live" aria-live="polite">
        {looking && <PreviewSkeleton label={t.tiles.looking} />}
        <Fold open={found !== null}>
          {shown && (
            <div {...keep} tabIndex={-1} className="approval-place">
              <Preview
                group={shown}
                nameId={`${id}-name`}
                state={found === shown ? approval?.kind : undefined}
                listed={listed(shown)}
                offerOpen={offerOpen}
                // In the press itself, or the browser blocks the new tab.
                onConnect={() => connect(shown.did, { host: shown.host })}
              />
              {found && <ApprovalStatus group={found} nameId={`${id}-name`} />}
            </div>
          )}
        </Fold>
        {problem && (
          <p className="error">
            {problem.error instanceof ApiError && problem.error.error === 'GroupNotFound'
              ? t.tiles.noGroup(problem.input)
              : errorText(t, problem.error)}
          </p>
        )}
      </div>
      <p className="small-note">
        {t.tiles.footnote}
        {!settingUp && ` ${t.tiles.nothingAdded}`}
      </p>
    </>
  );
}

/** What went wrong signing in to a group's host, naming the group once it's known, with another try if that can help. */
export function SignInProblem({
  error,
  group,
  busy,
  onRetry
}: {
  error: Problem;
  group?: GroupInfo & { host?: string };
  busy: boolean;
  onRetry: () => void;
}) {
  const t = useT();
  const text = {
    NotAMember: group && t.tiles.notMember(groupName(group)),
    GroupSignIn: group?.host && t.tiles.unfinished(group.host, groupName(group)),
    GroupNotReady: group && t.tiles.notReady(groupName(group))
  }[error];
  return (
    <div className="add-retry">
      <p className="error">{text || t.errors[error]}</p>
      {error !== 'NotAMember' && (
        <Button type="button" className="btn btn-dark btn-sm" busy={busy} onClick={onRetry}>
          {t.tiles.tryAgain}
        </Button>
      )}
    </div>
  );
}

function Preview({
  group,
  nameId,
  state,
  listed,
  offerOpen,
  onConnect
}: {
  group: GroupLookup;
  nameId: string;
  /** How far its approval is, if it was started. */
  state?: Approval['kind'];
  /** Whether it is among the person's groups already. */
  listed: boolean;
  /** Whether a group already connected can be opened: not from the welcome screen, which would be left. */
  offerOpen: boolean;
  onConnect: () => void;
}) {
  const t = useT();
  const connected = state === 'connected';
  return (
    <div className="group-preview">
      <Avatar did={group.did} people={{ [group.did]: group.handle ?? null }} index={2} size={40} src={group.avatar} />
      <span className="group-preview-text">
        <strong id={nameId}>{groupName(group)}</strong>
        <span className="small-note">{t.tiles.on(group.host)}</span>
        {connected ? (
          <span className="small-note ok">{t.found.connected}</span>
        ) : (
          listed && <span className="small-note">{t.tiles.alreadyIn}</span>
        )}
        {!group.isGroup && <span className="small-note">{t.tiles.notAGroup}</span>}
      </span>
      {connected || listed ? (
        offerOpen && (
          <Link to={paths.group(group.did)} className="btn btn-dark">
            {t.tiles.open}
          </Link>
        )
      ) : (
        !state && (
          <Button type="button" className="btn btn-dark" onClick={onConnect}>
            {t.tiles.connectButton}
          </Button>
        )
      )}
    </div>
  );
}
