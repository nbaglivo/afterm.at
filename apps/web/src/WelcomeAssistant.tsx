import type { Ref } from 'react';
import { ChatSample, ConnectorUrl } from './Assistants.tsx';
import { paths } from './router.ts';
import { useT } from './i18n/index.tsx';

/** What an assistant is for, and its guide in a new tab; `opened` once the person went to see it. */
export function AssistantStep({ title, onNext, opened, onOpen }: {
  title: Ref<HTMLHeadingElement>;
  onNext: () => void;
  opened: boolean;
  onOpen: () => void;
}) {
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
