import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type GroupInfo, type SearchState, api } from './api.ts';
import { connecting, welcomeAdded } from './connect.ts';
import { AddStep, AssistantStep, FindStep } from './WelcomeSteps.tsx';
import { type RedirectError, useT } from './i18n/index.tsx';

export type Step = 'find' | 'add' | 'assistant';
/** A group sign-in started from a step of the dialog, back with the group connected or what went wrong. */
export type Returned = { step: 'find' | 'add'; connected?: string; error?: RedirectError; group?: string };

/**
 * What the address says about a sign-in started from the dialog; `error` is its `?error=`. It names a
 * group only if this tab sent that group to sign in.
 */
export function readReturned(search: string, error: RedirectError | null): Returned | null {
  const query = new URLSearchParams(search);
  const step = query.get('welcome');
  if (step !== 'find' && step !== 'add') return null;
  const tried = connecting.get();
  const returned: Returned = { step };
  if (error) returned.error = error;
  if (tried && query.get('connected') === tried) returned.connected = tried;
  if (tried && query.get('group') === tried) returned.group = tried;
  return returned;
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
  returned,
  onClose
}: {
  steps: Step[];
  returned: Returned | null;
  groups: GroupInfo[];
  onClose: () => void;
}): ReactNode {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<Step>(returned?.step ?? steps[0]!);
  const [guideOpened, setGuideOpened] = useState(false);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  // After the dialog opens, which moves the focus to its first button.
  useEffect(() => title.current?.focus(), [step]);

  const close = () => ref.current?.close();
  const next = () => {
    const following = steps[steps.indexOf(step) + 1];
    if (following) setStep(following);
    else close();
  };
  const closed = () => {
    // Open again: StrictMode ran the effect twice.
    if (ref.current?.open) return;
    // If this fails, the dialog may show once more.
    api.welcomeSeen().catch(() => {});
    welcomeAdded.clear();
    onClose();
  };

  return (
    <dialog ref={ref} className="welcome-dialog" aria-labelledby="welcome-title" onClose={closed}>
      <div className="welcome">
        <div className="welcome-rail">
          <h2 className="display sm" id="welcome-title">
            {t.welcome.title}
          </h2>
          <ol className="welcome-steps">
            {steps.map((s, i) => (
              <li key={s}>
                <button type="button" aria-current={s === step ? 'step' : undefined} onClick={() => setStep(s)}>
                  <span className="welcome-num" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span className="welcome-step-name">{t.welcome.steps[s]}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
        <div className="welcome-main">
          {step === 'find' && <FindStep title={title} onNext={next} />}
          {step === 'add' && <AddStep title={title} onNext={next} />}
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
