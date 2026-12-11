import type { ReactNode } from 'react';
import { Link } from './bits.tsx';
import { Footer } from './Flourish.tsx';
import { useT } from './i18n/index.tsx';
import type { PrivacyBlock, PrivacyLine } from './i18n/en.ts';
import { LanguageSwitch } from './Login.tsx';
import { paths } from './router.ts';
import { Wordmark } from './Wordmark.tsx';

const EMAIL = 'privacy@afterm.at';

/** The privacy policy: open to anyone, signed in or not. */
export function Privacy() {
  const t = useT();
  const p = t.privacy;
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
      <article className="card panel policy">
        <h1 className="display">{p.title}</h1>
        <p className="muted">{p.updated}</p>
        {p.intro.map((text, i) => (
          <p key={i}>{inline(text)}</p>
        ))}
        {p.sections.map((s) => (
          <section key={s.title}>
            <h2>{s.title}</h2>
            {s.blocks.map((b, i) => (
              <Block key={i} block={b} />
            ))}
          </section>
        ))}
      </article>
      <Footer />
    </main>
  );
}

function Block({ block }: { block: PrivacyBlock }) {
  if ('items' in block)
    return (
      <ul>
        {block.items.map((item, i) => (
          <li key={i}>
            <Line line={item} />
          </li>
        ))}
      </ul>
    );
  return (
    <p>
      <Line line={block} />
    </p>
  );
}

function Line({ line }: { line: PrivacyLine | { text: string } }) {
  if (typeof line === 'string') return <>{inline(line)}</>;
  return (
    <>
      {'lead' in line && <strong>{line.lead}</strong>}
      {inline(line.text)}
    </>
  );
}

/** `code` in backticks, and the contact address as a mail link. */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|privacy@afterm\.at)/).map((part, i) => {
    if (part === EMAIL) return <a key={i} href={`mailto:${EMAIL}`}>{EMAIL}</a>;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 1) return <code key={i}>{part.slice(1, -1)}</code>;
    return part;
  });
}
