import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type GroupInfo, type SearchState, api } from './api.ts';
import { createdGroup, readSignIn, welcomeAdded } from './connect.ts';
import { connectInitial } from './ConnectGroup.tsx';
import { Check, foundTitle } from './FoundGroups.tsx';
import { useGroupSearch } from './group-search.ts';
import { type AddForm, AddStep, SearchCard } from './WelcomeAdd.tsx';
import { AssistantStep } from './WelcomeAssistant.tsx';
import { FindStep } from './WelcomeFind.tsx';
import { type RedirectError, errorText, useT } from './i18n/index.tsx';

export type Step = 'find' | 'add' | 'assistant';
/**
 * A group sign-in started from a step of the dialog, back with the group connected or what went wrong, or
 * `unfinished`: the page was loaded again after a group was created, without coming back from its host.
 */
export type Returned = {
  step: 'find' | 'add';
  connected?: string;
  error?: RedirectError;
  group?: string;
  unfinished?: true;
};

/**
 * What the address says about a sign-in started from the dialog; `error` is its `?error=`. It names a
 * group only if this tab sent that group to sign in.
 */
export function readReturned(search: string, error: RedirectError | null): Returned | null {
  const step = new URLSearchParams(search).get('welcome');
  if (step !== 'find' && step !== 'add') return null;
  return { step, ...(error ? { error } : {}), ...readSignIn(search) };
}

/** The steps to offer, or null not to show the dialog. Coming back to a step always keeps it. */
export function welcomeSteps({
  seen,
  search,
  assistants,
  groups,
  invites,
  otherReturn,
  returned
}: {
  seen: boolean;
  search: SearchState;
  /** How many assistants are connected. */
  assistants: number;
  groups: number;
  invites: number;
  /** Home has the result of something else to tell. */
  otherReturn: boolean;
  returned: Returned | null;
}): Step[] | null {
  if (seen) return null;
  if (!returned && (otherReturn || invites > 0)) return null;
  const steps: Step[] = [];
  if (search === 'ask' || returned?.step === 'find') steps.push('find');
  steps.push('add');
  if (assistants === 0) steps.push('assistant');
  return steps.length === 1 && groups > 0 && !returned ? null : steps;
}

/**
 * The welcome screen, a modal over Home shown once: every step can be skipped. Closing it in any way
 * marks it seen; a click on the backdrop does nothing.
 */
export function Welcome({
  steps,
  search: choice,
  returned,
  groups,
  onClose
}: {
  steps: Step[];
  search: SearchState;
  returned: Returned | null;
  groups: GroupInfo[];
  onClose: () => void;
}): ReactNode {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<Step>(returned?.step ?? steps[0]!);
  // The form open in the add step: on the connect one if a group's sign-in went wrong there, or on the start
  // one if a group was created but not finished.
  const [form, setForm] = useState<AddForm | null>(() => {
    if (returned?.unfinished) return 'start';
    return returned?.step === 'add' && connectInitial(returned.error, returned.group) ? 'connect' : null;
  });
  const [guideOpened, setGuideOpened] = useState(false);
  // Here rather than in a step, so the search goes on when the step changes. Without its step, there is none.
  const search = useGroupSearch(steps.includes('find') ? choice : 'unavailable');
  const { view } = search;
  // Whether the person moved on while it ran, or was about to: then the other steps tell how it goes.
  const [left, setLeft] = useState(false);
  const [added] = useState(() => {
    if (returned?.connected) welcomeAdded.add(returned.connected, returned.step);
    return welcomeAdded.list();
  });
  const addedIn = (s: Returned['step']) =>
    added.filter((a) => a.step === s).flatMap((a) => groups.find((g) => g.did === a.did && g.connected !== false) ?? []);
  const connected = addedIn('find');
  const addedHere = addedIn('add');
  // Just added, though not listed yet: told without a name.
  if (returned?.step === 'add' && returned.connected && !addedHere.some((g) => g.did === returned.connected)) {
    addedHere.push({ did: returned.connected });
  }
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  // After the dialog opens, which moves the focus to its first button.
  useEffect(() => title.current?.focus(), [step, form]);

  const close = () => ref.current?.close();
  const open = (s: Step) => {
    if (s === step) return;
    if (view.kind === 'searching' || (view.kind === 'offer' && view.saving)) setLeft(true);
    setForm(null);
    setStep(s);
  };
  const next = () => {
    const following = steps[steps.indexOf(step) + 1];
    if (following) open(following);
    else close();
  };
  const closed = () => {
    // Open again: StrictMode ran the effect twice.
    if (ref.current?.open) return;
    // If this fails, the dialog may show once more.
    api.welcomeSeen().catch(() => {});
    welcomeAdded.clear();
    const created = createdGroup.get('welcome-add');
    if (created) createdGroup.clear(created.did);
    onClose();
  };

  const done = { find: view.kind === 'done', add: addedHere.length > 0, assistant: guideOpened };
  let status = '';
  if (left && step !== 'find') {
    if (view.kind === 'searching') status = t.found.searching;
    else if (view.kind === 'done') status = foundTitle(t, view.groups.length + connected.length);
    else if (view.kind === 'failed' || (view.kind === 'offer' && view.error !== null)) status = errorText(t, view.error);
  }

  return (
    <dialog ref={ref} className="welcome-dialog" aria-labelledby="welcome-title" onClose={closed}>
      <div className="welcome">
        <div className="welcome-rail">
          <h2 className="display sm" id="welcome-title">
            {t.welcome.title}
          </h2>
          <ol className="welcome-steps" aria-labelledby="welcome-title">
            {steps.map((s, i) => (
              <li key={s}>
                <button type="button" aria-current={s === step ? 'step' : undefined} onClick={() => open(s)}>
                  <span className={done[s] ? 'welcome-num ok' : 'welcome-num'} aria-hidden="true">
                    {done[s] ? <Check /> : s === 'find' && view.kind === 'searching' ? <span className="spinner" /> : i + 1}
                  </span>
                  <span className="welcome-step-name">{t.welcome.steps[s]}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
        <div className="welcome-main">
          {/* Reads out the search in the steps after its own, also where its card doesn't show. */}
          <p className="visually-hidden" aria-live="polite">
            {status}
          </p>
          {step === 'find' && (
            <FindStep
              title={title}
              onNext={next}
              search={search}
              connected={connected}
              returned={returned?.step === 'find' ? returned : null}
            />
          )}
          {step === 'add' && (
            <AddStep
              title={title}
              onNext={next}
              last={steps.at(-1) === 'add'}
              form={form}
              onForm={setForm}
              groups={groups}
              added={addedHere}
              returned={returned?.step === 'add' ? returned : null}
            >
              {left && (
                <SearchCard
                  view={view}
                  connected={connected.length}
                  onOpen={() => open('find')}
                  onRetry={() => {
                    title.current?.focus();
                    // If the yes wasn't saved, it is first.
                    if (view.kind === 'offer') search.start();
                    else search.retry();
                  }}
                />
              )}
            </AddStep>
          )}
          {step === 'assistant' && (
            <AssistantStep title={title} onNext={next} opened={guideOpened} onOpen={() => setGuideOpened(true)} />
          )}
        </div>
        <button type="button" className="welcome-close" aria-label={t.welcome.close} onClick={close}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
    </dialog>
  );
}
