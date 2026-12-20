import type { ReactNode } from 'react';
import { Link } from './bits.tsx';
import { Footer } from './Flourish.tsx';
import { useT } from './i18n/index.tsx';
import type { DocBlock, DocLine, DocSection } from './i18n/en.ts';
import { LanguageSwitch } from './LanguageSwitch.tsx';
import { paths } from './router.ts';
import { Wordmark } from './Wordmark.tsx';

/** The privacy policy: open to anyone, signed in or not. */
export function Privacy() {
  const p = useT().privacy;
  return <DocPage title={p.title} note={p.updated} intro={p.intro} sections={p.sections} />;
}

/** Help and how to reach us: open to anyone, signed in or not. */
export function Support() {
  const s = useT().support;
  return <DocPage title={s.title} intro={s.intro} sections={s.sections} />;
}

type Props = { title: string; note?: string; intro: string[]; sections: DocSection[] };

/** A plain page of text, outside the app's frame, with the language switch. */
function DocPage({ title, note, intro, sections }: Props) {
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
        <h1 className="display">{title}</h1>
        {note && <p className="muted">{note}</p>}
        {intro.map((text, i) => (
          <p key={i}>{inline(text)}</p>
        ))}
        {sections.map((s) => (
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

function Block({ block }: { block: DocBlock }) {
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

function Line({ line }: { line: DocLine | { text: string } }) {
  if (typeof line === 'string') return <>{inline(line)}</>;
  return (
    <>
      {'lead' in line && <strong>{line.lead}</strong>}
      {inline(line.text)}
    </>
  );
}

const LINK = /^\[([^\]]+)\]\((\/[^)]*)\)$/;

/** `code` in backticks, [words](/path) as an in-app link, and an @afterm.at address as a mail link. */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\[[^\]]+\]\(\/[^)]*\)|[a-z]+@afterm\.at)/).map((part, i) => {
    if (/^[a-z]+@afterm\.at$/.test(part)) return <a key={i} href={`mailto:${part}`}>{part}</a>;
    const link = LINK.exec(part);
    if (link) return <Link key={i} to={link[2]!}>{link[1]}</Link>;
    if (part.length > 1 && part.startsWith('`') && part.endsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    return part;
  });
}
