import { useState, useSyncExternalStore } from 'react';
import { Link } from './bits.tsx';
import { Footer } from './Flourish.tsx';
import { useT } from './i18n/index.tsx';
import { LanguageSwitch } from './LanguageSwitch.tsx';
import { paths } from './router.ts';
import { Wordmark } from './Wordmark.tsx';

const HELP = {
  claude: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp',
  chatgpt: 'https://help.openai.com/en/articles/12584461-connectors-in-chatgpt'
};

/** How to connect an AI assistant over MCP: open to anyone, signed in or not. */
export function Assistants() {
  const t = useT();
  const a = t.assistants;
  return (
    <main className="landing">
      <header className="landing-top">
        <Link to={paths.home} className="brand">
          <Wordmark melted={false} />
        </Link>
        <span className="landing-top-actions">
          <LanguageSwitch />
        </span>
      </header>
      <article className="card panel policy assistants">
        <h1 className="display">{a.title}</h1>
        <p>{a.lede}</p>
        <ChatSample />
        <p>{a.can}</p>
        <ConnectorUrl />
        <h2>{a.beforeTitle}</h2>
        <p>{a.before}</p>
        <h2>Claude</h2>
        <Steps steps={a.claudeSteps} note={a.claudeNote} help={HELP.claude} />
        <h2>ChatGPT</h2>
        <Steps steps={a.chatgptSteps} note={a.chatgptNote} help={HELP.chatgpt} />
        <h2>{a.otherTitle}</h2>
        <p>{a.other}</p>
        <p>
          {a.disconnectBefore}
          <Link to={paths.settings}>{a.disconnectLink}</Link>
          {a.disconnectAfter}
        </p>
      </article>
      <Footer />
    </main>
  );
}

function Steps({ steps, note, help }: { steps: string[]; note: string; help: string }) {
  const t = useT();
  return (
    <>
      <ol>
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <p className="small-note">
        {note}{' '}
        <a href={help} target="_blank" rel="noreferrer">
          {t.assistants.help}
        </a>
      </p>
    </>
  );
}

const noChange = () => () => {};
/** This site's address; the page rendered at build time assumes the public one. */
const useOrigin = () => useSyncExternalStore(noChange, () => location.origin, () => 'https://afterm.at');

/** An example exchange with an assistant. */
export function ChatSample() {
  const a = useT().assistants;
  return (
    <div className="chat-sample" aria-hidden="true">
      <p className="chat-ask">{a.exampleAsk}</p>
      <p className="chat-answer">{a.exampleAnswer}</p>
    </div>
  );
}

/** The URL to paste, with a Copy button; without a clipboard it asks to copy by hand. */
export function ConnectorUrl() {
  const t = useT();
  const url = `${useOrigin()}/mcp`;
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () => {
    const write = navigator.clipboard?.writeText(url) ?? Promise.reject(new Error('no clipboard'));
    write.then(
      () => setCopied(true),
      () => setCopied(false)
    );
  };
  return (
    <div className="connector-url">
      <span className="field-label">{t.assistants.urlLabel}</span>
      <div className="connector-url-row">
        <code>{url}</code>
        <button type="button" className="btn btn-dark btn-sm" onClick={copy}>
          {t.assistants.copy}
        </button>
      </div>
      {copied !== null && (
        <p className={copied ? 'ok small-note' : 'small-note'} role="status">
          {copied ? t.assistants.copied : t.assistants.copyByHand}
        </p>
      )}
    </div>
  );
}
