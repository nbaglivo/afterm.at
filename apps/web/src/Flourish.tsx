import { type CSSProperties, useEffect, useRef } from 'react';
import { Link } from './bits.tsx';
import { type IconName, coloured, iconElement, iconParts } from './icons.ts';
import { useT } from './i18n/index.tsx';
import { money } from './look.ts';
import { setAnimations, useAnimations } from './motion.ts';
import { paths } from './router.ts';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function spawn(parent: HTMLElement, el: HTMLElement) {
  el.addEventListener('animationend', () => el.remove(), { once: true });
  parent.append(el);
}

/** Runs `tick` now and every `ms` while animations are on and the tab is visible. */
function useTicker(tick: () => void, ms: number, on: boolean) {
  const latest = useRef(tick);
  latest.current = tick;
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      clearInterval(timer);
      if (document.hidden) return;
      latest.current();
      timer = setInterval(() => latest.current(), ms);
    };
    start();
    document.addEventListener('visibilitychange', start);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', start);
    };
  }, [ms, on]);
}

type Bubble = { icon: IconName; who: string; amount: number };

/**
 * Made-up expenses for the hero: real ones would show people's spending to
 * anyone looking at the screen. Their words are the dictionary's `bubbles`, in order.
 */
const BUBBLES: Bubble[] = [
  { icon: 'pizza', who: 'Ana', amount: 4200 },
  { icon: 'train', who: 'Leo', amount: 11850 },
  { icon: 'wine', who: 'Sam', amount: 2700 },
  { icon: 'cart', who: 'Marta', amount: 6310 },
  { icon: 'home', who: 'Leo', amount: 34000 },
  { icon: 'receipt', who: 'Ana', amount: 5840 },
  { icon: 'plane', who: 'Sam', amount: 21000 },
  { icon: 'coffee', who: 'Marta', amount: 680 },
  { icon: 'taxi', who: 'Ana', amount: 1920 },
  { icon: 'cake', who: 'Leo', amount: 2400 },
  { icon: 'ticket', who: 'Sam', amount: 7500 },
  { icon: 'fuel', who: 'Marta', amount: 5230 }
];

/**
 * Expense pills rising through the hero, one after another. Put it first in
 * the hero: it stays between the hero's text and its right edge.
 */
export function HeroBubbles() {
  const t = useT();
  const on = useAnimations();
  const sky = useRef<HTMLDivElement>(null);
  const next = useRef(0);

  const bubble = () => {
    const root = sky.current;
    if (!root) return;
    const i = next.current++ % BUBBLES.length;
    const b = BUBBLES[i]!;
    const el = document.createElement('span');
    el.className = 'bubble';
    const e = document.createElement('span');
    e.className = coloured(b.icon) ? 'e e-light' : 'e';
    e.append(iconElement(b.icon));
    const who = document.createElement('b');
    who.textContent = b.who;
    el.append(e, who, ` ${t.bubbles[i]} · ${money(b.amount, 'EUR')}`);
    const hero = root.getBoundingClientRect();
    const heading = root.parentElement?.querySelector('.hero-text')?.getBoundingClientRect();
    const from = (heading ? heading.right - hero.left : 0) + 12;
    const to = hero.width - 330;
    el.style.left = `${to > from ? rnd(from, to) : rnd(10, Math.max(10, hero.width - 260))}px`;
    el.style.setProperty('--sway', `${rnd(-40, 40)}px`);
    el.style.setProperty('--dur', `${rnd(6, 8)}s`);
    spawn(root, el);
  };
  useTicker(bubble, 3200, on);

  useEffect(() => {
    if (!on) sky.current?.replaceChildren();
  }, [on]);

  return <div ref={sky} className="hero-sky" aria-hidden="true" />;
}

const pizza = iconParts('pizza');

/** The footer of the signed-out page, with the animations switch. */
export function Footer() {
  const t = useT();
  return (
    <footer className="footer">
      <span className="footer-links">
        <span>
          Afterm<span className="rose">.at</span>
        </span>
        <Link to={paths.support}>{t.support.link}</Link>
        <Link to={paths.privacy}>{t.privacy.link}</Link>
      </span>
      <AnimationsSwitch />
    </footer>
  );
}

/** The switch for the animations: a pizza that rolls across, in colour when on. */
export function AnimationsSwitch({ bare }: { bare?: boolean }) {
  const t = useT();
  const on = useAnimations();
  return (
    <button
      className="switch"
      role="switch"
      aria-checked={on}
      aria-label={bare ? t.common.animations : undefined}
      onClick={() => setAnimations(!on)}
    >
      {!bare && t.common.animations}
      <span className="switch-track" aria-hidden="true">
        <span className="switch-knob">
          <svg
            className="ic"
            viewBox="0 0 24 24"
            style={{ '--c': pizza.stroke, '--tint': pizza.tint } as CSSProperties}
            dangerouslySetInnerHTML={{ __html: pizza.body }}
          />
        </span>
      </span>
    </button>
  );
}
