import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type GroupInfo, type SearchState, api } from './api.ts';
import { useApprovals } from './approvals.tsx';
import { createdGroup } from './created-group.ts';
import { Check, foundTitle } from './FoundGroups.tsx';
import { useGroupSearch } from './group-search.ts';
import { type AddForm, AddStep, SearchCard } from './WelcomeAdd.tsx';
import { AssistantStep } from './WelcomeAssistant.tsx';
import { FindStep } from './WelcomeFind.tsx';
import { errorText, useT } from './i18n/index.tsx';

export type Step = 'find' | 'add' | 'assistant';
/** The steps to offer, or null not to show the dialog. A group created in it but not finished always keeps it. */
export function welcomeSteps({
  seen,
  search,
  assistants,
  groups,
  invites,
  otherReturn,
  unfinished
}: {
  seen: boolean;
  search: SearchState;
  /** How many assistants are connected. */
  assistants: number;
  groups: number;
  invites: number;
  /** Home has the result of something else to tell. */
  otherReturn: boolean;
  /** A group was created in the dialog, but isn't connected yet. */
  unfinished: boolean;
}): Step[] | null {
  if (seen) return null;
  if (!unfinished && (otherReturn || invites > 0)) return null;
  const steps: Step[] = [];
  if (search === 'ask') steps.push('find');
  steps.push('add');
  if (assistants === 0) steps.push('assistant');
  return steps.length === 1 && groups > 0 && !unfinished ? null : steps;
}

/**
 * The welcome screen, a modal over Home shown once: every step can be skipped. Closing it in any way
 * marks it seen; a click on the backdrop does nothing. Groups are approved in a new tab while it stays open.
 * `unfinished`: a group created in it isn't connected yet, so it opens on that group.
 */
export function Welcome({
  steps,
  search: choice,
  unfinished,
  groups,
  onClose
}: {
  steps: Step[];
  search: SearchState;
  unfinished: boolean;
  groups: GroupInfo[];
  onClose: () => void;
}): ReactNode {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<Step>(unfinished ? 'add' : steps[0]!);
  // The form open in the add step.
  const [form, setForm] = useState<AddForm | null>(unfinished ? 'start' : null);
  // The form closed because its group connected: the focus stays where the person has it.
  const byOutcome = useRef(false);
  const [guideOpened, setGuideOpened] = useState(false);
  // Here rather than in a step, so the search goes on when the step changes. Without its step, there is none.
  const search = useGroupSearch(steps.includes('find') ? choice : 'unavailable');
  const { view } = search;
  // Whether the person moved on while it ran, or was about to: then the other steps tell how it goes.
  const [left, setLeft] = useState(false);
  // The groups connected or created in the add step, the newest last. Each one's state is the approvals'.
  const { of } = useApprovals();
  const [added, setAdded] = useState<string[]>([]);
  const add = (did: string) => setAdded((a) => (a.includes(did) ? a : [...a, did]));
  // Taken when created, as the form may be gone by the time it connects.
  const created = createdGroup
    .list()
    .filter((g) => g.place === 'welcome')
    .map((g) => g.did)
    .join(' ');
  useEffect(() => {
    for (const did of created.split(' ').filter(Boolean)) add(did);
  }, [created]);
  const addedHere = added.flatMap((did) => {
    const approval = of(did);
    return approval?.kind === 'connected' ? [approval.group] : [];
  });
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  // After the dialog opens, which moves the focus to its first button.
  useEffect(() => {
    const quiet = byOutcome.current;
    byOutcome.current = false;
    if (quiet && document.activeElement && document.activeElement !== document.body) return;
    title.current?.focus();
  }, [step, form]);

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
    // A group created here stays kept until it connects, which forgets it: it is never created again.
    onClose();
  };

  const done = { find: view.kind === 'done', add: addedHere.length > 0, assistant: guideOpened };
  let status = '';
  if (left && step !== 'find') {
    if (view.kind === 'searching') status = t.found.searching;
    else if (view.kind === 'done') status = foundTitle(t, view.groups.length);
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
            <FindStep title={title} onNext={next} search={search} />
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
              // Kept from the start: the form may be gone by the time it connects.
              onStarted={add}
              onCreated={(g) => {
                add(g.did);
                // Its form has nothing left to show: back to the choices, which say it is ready.
                byOutcome.current = true;
                setForm(null);
              }}
            >
              {left && (
                <SearchCard
                  view={view}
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
