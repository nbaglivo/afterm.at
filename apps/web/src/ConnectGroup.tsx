import { useEffect, useRef, useState } from 'react';
import { ApiError, type From, type GroupInfo, type GroupLookup, api } from './api.ts';
import { Avatar, Button, Fold, Link } from './bits.tsx';
import { useConnect } from './connect.ts';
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

/** What a redirect left to tell: the connect form, with what went wrong for which group. */
export type TilesInitial = { open: 'connect'; error?: RedirectError; group?: string };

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
export const connectOptions = (group: string, initial?: TilesInitial): { setup?: true } =>
  initial?.error === 'GroupNotReady' && initial.group === group ? { setup: true } : {};

type Redirect = { error: Problem; group: string; ready: boolean };

/** Looks a group up by its handle, DID or link, shows it, and connects it. */
export function ConnectGroup({ groups, from, initial }: { groups: GroupInfo[]; from: From; initial?: TilesInitial }) {
  const t = useT();
  const [input, setInput] = useState('');
  const [found, setFound] = useState<GroupLookup | null>(null);
  // The last preview, kept while it folds away.
  const [shown, setShown] = useState<GroupLookup | null>(null);
  const [problem, setProblem] = useState<{ error: unknown; input: string } | null>(null);
  const [looking, setLooking] = useState(false);
  const [redirect, setRedirect] = useState<Redirect | null>(() =>
    (initial?.error === 'NotAMember' || initial?.error === 'GroupSignIn' || initial?.error === 'GroupNotReady') && initial.group
      ? { error: initial.error, group: initial.group, ready: false }
      : null
  );
  const { busy: connectingTo, error: connectError, connect: signIn, clearError } = useConnect(from);
  const connect = (group: string) => signIn(group, connectOptions(group, initial));
  const busy = connectingTo !== null;
  const [homeDomain, setHomeDomain] = useState('');
  // Only the latest lookup's answer counts.
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = (g: GroupLookup | null) => {
    setFound(g);
    if (g) setShown(g);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    api.host().then((r) => setHomeDomain(r.handleDomain.replace(/^\./, '')), () => setHomeDomain(''));
  }, []);

  // After a redirect, the group is looked up by its DID to name it and fill the preview.
  const redirectGroup = redirect?.group;
  useEffect(() => {
    if (!redirectGroup) return;
    const n = ++seq.current;
    const ready = () => setRedirect((r) => r && { ...r, ready: true });
    api.lookupGroup(redirectGroup).then(
      (g) => {
        if (n !== seq.current) return;
        show(g);
        setInput((v) => v || g.handle || g.did);
        ready();
      },
      () => {
        if (n === seq.current) ready();
      }
    );
  }, [redirectGroup]);

  const change = (value: string) => {
    setInput(value);
    setRedirect(null);
    clearError();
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

  const known = redirect && (found?.did === redirect.group ? found : groups.find((g) => g.did === redirect.group));

  // Finishing a new group writes its first setup to it.
  const target = redirect?.group ?? found?.did;
  const settingUp = target !== undefined && connectOptions(target, initial).setup === true;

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
      {/* Read out as it changes: the lookup, the preview and what went wrong. */}
      <div className="add-live" aria-live="polite">
        {looking && <PreviewSkeleton label={t.tiles.looking} />}
        <Fold open={found !== null}>
          {shown && <Preview group={shown} busy={busy} offerOpen={from === 'groups'} offerConnect={!redirect} onConnect={() => connect(shown.did)} />}
        </Fold>
        {problem && (
          <p className="error">
            {problem.error instanceof ApiError && problem.error.error === 'GroupNotFound'
              ? t.tiles.noGroup(problem.input)
              : errorText(t, problem.error)}
          </p>
        )}
        {redirect?.ready && (
          <SignInProblem error={redirect.error} group={known ?? undefined} busy={busy} onRetry={() => connect(redirect.group)} />
        )}
        {connectError !== null && <p className="error">{errorText(t, connectError)}</p>}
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
  busy,
  offerOpen,
  offerConnect,
  onConnect
}: {
  group: GroupLookup;
  busy: boolean;
  /** Whether a group already connected can be opened: not from the welcome screen, which would be left. */
  offerOpen: boolean;
  offerConnect: boolean;
  onConnect: () => void;
}) {
  const t = useT();
  return (
    <div className="group-preview">
      <Avatar did={group.did} people={{ [group.did]: group.handle ?? null }} index={2} size={40} src={group.avatar} />
      <span className="group-preview-text">
        <strong>{groupName(group)}</strong>
        <span className="small-note">{t.tiles.on(group.host)}</span>
        {group.connected && <span className="small-note">{t.tiles.alreadyIn}</span>}
        {!group.isGroup && <span className="small-note">{t.tiles.notAGroup}</span>}
      </span>
      {group.connected ? (
        offerOpen && (
          <Link to={paths.group(group.did)} className="btn btn-dark">
            {t.tiles.open}
          </Link>
        )
      ) : (
        offerConnect && (
          <Button type="button" className="btn btn-dark" busy={busy} onClick={onConnect}>
            {t.tiles.connectButton}
          </Button>
        )
      )}
    </div>
  );
}
