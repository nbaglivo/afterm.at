import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type GroupInfo, api } from './api.ts';
import { type Outcome, type Problem, announce } from './approvals.tsx';
import { Link } from './bits.tsx';
import { useT } from './i18n/index.tsx';
import { groupName } from './names.ts';
import { paths } from './router.ts';
import { Wordmark } from './Wordmark.tsx';

// The pages of the tab that goes to a group's host and back, outside the app shell.

export function Frame({ children }: { children?: ReactNode }) {
  const t = useT();
  return (
    <main className="landing group-tab">
      <header className="landing-top">
        <span className="brand">
          <Wordmark melted={false} />
        </span>
      </header>
      <section className="card panel">
        {children}
        <Link to={paths.home} className="btn btn-soft">
          {t.approval.goTo}
        </Link>
      </section>
    </main>
  );
}

const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const HOST = new RegExp(`^(?:localhost|${LABEL}(?:\\.${LABEL})+)(?::\\d{1,5})?$`, 'i');

/** Shown while the tab that opened this one asks the server where to send it. */
export function Connecting() {
  const t = useT();
  // Anyone can make a link here: only a host name is shown.
  const host = new URLSearchParams(location.search).get('host') ?? '';
  return (
    <Frame>
      <p role="status" className="group-tab-wait">
        <span className="spinner" aria-hidden="true" />
        {HOST.test(host) ? t.approval.taking(host) : t.approval.takingUnnamed}
      </p>
    </Frame>
  );
}

const CODES = new Map<string | null, Problem>([
  ['notMember', 'NotAMember'],
  ['groupSignIn', 'GroupSignIn'],
  ['groupNotReady', 'GroupNotReady'],
  ['group', 'GroupFailed']
]);

/** What the server's redirect says: the group, and the problem unless it connected. */
function readOutcome(search: string): Partial<Outcome> {
  const query = new URLSearchParams(search);
  const did = (key: string) => {
    const value = query.get(key);
    return value?.startsWith('did:') ? value : undefined;
  };
  if (!query.has('error')) return { group: did('connected') };
  const problem = CODES.get(query.get('error'));
  return problem ? { group: did('group'), problem } : {};
}

const KEPT = 'afterm.connected';

/** The server's redirect, kept for this tab only: a reload, once the address is clean, shows it again. */
function outcomeQuery(): string {
  const query = new URLSearchParams(location.search);
  try {
    if (query.has('connected') || query.has('error')) sessionStorage.setItem(KEPT, location.search);
    else return sessionStorage.getItem(KEPT) ?? location.search;
  } catch {
    // Storage may be off: a reload then shows the general text.
  }
  return location.search;
}

/** Where every group sign-in ends: tells the other tabs, and closes itself once connected. */
export function Connected() {
  const t = useT();
  const [{ group, problem }] = useState(() => readOutcome(outcomeQuery()));
  // The person's own list, to name the group from. Empty when it can't be had.
  const [groups, setGroups] = useState<GroupInfo[] | null>(null);
  const done = useRef(false);
  useEffect(() => {
    // StrictMode runs this twice.
    if (done.current) return;
    done.current = true;
    window.history.replaceState(window.history.state, '', paths.connected);
    if (!group) return;
    announce(problem ? { group, problem } : { group });
    // A problem stays, to be read.
    if (problem) return;
    api.groups().then((r) => setGroups(r.groups), () => setGroups([]));
    window.close();
  }, [group, problem]);

  const listed = groups?.find((g) => g.did === group);
  // Never its bare DID.
  const named = listed && (listed.displayName || listed.handle) ? groupName(listed) : null;
  if (!group || problem || listed?.connected === false) {
    return (
      <Frame>
        <div role="alert" className="stack-xs">
          <h1 className="display sm">{t.approval.notConnected}</h1>
          {problem && <p>{t.errors[problem]}</p>}
          <p className="muted">{problem === 'NotAMember' ? t.approval.closeTab : t.approval.seeAfterm}</p>
        </div>
      </Frame>
    );
  }
  return (
    <Frame>
      <div role="status" className="stack-xs">
        {groups === null ? (
          <span className="group-tab-wait">
            <span className="spinner" aria-hidden="true" />
            <span className="visually-hidden">{t.common.loading}</span>
          </span>
        ) : listed?.connected === true ? (
          <>
            <h1 className="display sm">{named ? t.approval.connected(named) : t.approval.connectedUnnamed}</h1>
            <p className="muted">{t.approval.closeTab}</p>
          </>
        ) : (
          // Not in the person's list, or no list: anyone can make this link, so it claims nothing.
          <>
            <h1 className="display sm">{t.approval.unsure}</h1>
            <p className="muted">{t.approval.unsureText}</p>
          </>
        )}
      </div>
    </Frame>
  );
}
