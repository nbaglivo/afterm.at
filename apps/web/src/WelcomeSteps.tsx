import type { Ref } from 'react';
import { ChatSample, ConnectorUrl } from './Assistants.tsx';
import { paths } from './router.ts';
import { useT } from './i18n/index.tsx';

/** What every step gets: `title` takes the focus when the step opens, `onNext` leaves it. */
type StepProps = { title: Ref<HTMLHeadingElement>; onNext: () => void };

export function FindStep(props: StepProps) {
  return <Placeholder {...props} name={useT().welcome.steps.find} />;
}

export function AddStep(props: StepProps) {
  return <Placeholder {...props} name={useT().welcome.steps.add} />;
}

function Placeholder({ title, onNext, name }: StepProps & { name: string }) {
  const t = useT();
  return (
    <>
      <h3 ref={title} tabIndex={-1} className="display md">
        {name}
      </h3>
      <div className="welcome-actions">
        <button type="button" className="btn welcome-skip" onClick={onNext}>
          {t.welcome.skip}
        </button>
      </div>
    </>
  );
}

/** What an assistant is for, and its guide in a new tab; `opened` once the person went to see it. */
export function AssistantStep({ title, onNext, opened, onOpen }: StepProps & { opened: boolean; onOpen: () => void }) {
  const t = useT();
  return (
    <>
      <h3 ref={title} tabIndex={-1} className="display md">
        {t.welcome.assistantTitle}
      </h3>
      <p>{t.welcome.assistantText}</p>
      <ChatSample />
      <ConnectorUrl />
      <p className="small-note">{t.welcome.assistantCan}</p>
      <div className="welcome-actions">
        <button type="button" className={opened ? 'btn btn-dark' : 'btn welcome-skip'} onClick={onNext}>
          {opened ? t.welcome.done : t.welcome.skip}
        </button>
        <a
          href={paths.assistants}
          target="_blank"
          rel="noreferrer"
          className={opened ? 'btn btn-soft' : 'btn btn-dark'}
          onClick={onOpen}
        >
          {t.welcome.showMe}
        </a>
      </div>
    </>
  );
}
