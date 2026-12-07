import { type CSSProperties, type RefObject, useEffect, useRef } from 'react';
import { ICON_NAMES, type IconName, coloured, iconElement, iconParts } from './icons.ts';
import { setAnimations, useAnimations } from './motion.ts';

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

/** Expense icons drifting up and fading behind the page, mostly in the margins around `around`. */
export function Drift({ around }: { around: RefObject<HTMLElement | null> }) {
  const on = useAnimations();
  const sky = useRef<HTMLDivElement>(null);

  const drift = () => {
    if (!sky.current) return;
    const el = document.createElement('span');
    el.className = 'drift';
    el.append(iconElement(ICON_NAMES[Math.floor(Math.random() * ICON_NAMES.length)]!));
    const col = around.current?.getBoundingClientRect();
    let x = rnd(0, innerWidth - 40);
    if (col) {
      const left = col.left + 16;
      if (Math.min(left, innerWidth - col.right + 16) > 90 && Math.random() < 0.8)
        x = Math.random() < 0.5 ? rnd(8, left - 60) : rnd(col.right, innerWidth - 50);
    }
    const s = el.style;
    s.left = `${x}px`;
    s.top = `${rnd(innerHeight * 0.1, innerHeight - 40)}px`;
    s.setProperty('--size', `${rnd(24, 52)}px`);
    s.setProperty('--alpha', rnd(0.5, 0.85).toFixed(2));
    s.setProperty('--dx', `${rnd(-140, 140)}px`);
    s.setProperty('--dy', `${rnd(-220, -60)}px`);
    s.setProperty('--r0', `${rnd(-40, 40)}deg`);
    s.setProperty('--r1', `${rnd(-25, 25)}deg`);
    s.setProperty('--dur', `${rnd(5, 9)}s`);
    spawn(sky.current, el);
  };

  // A handful at once so the page doesn't open empty.
  useEffect(() => {
    if (!on) return;
    const timers = [1, 2, 3, 4, 5].map((i) => setTimeout(drift, i * 120));
    return () => timers.forEach(clearTimeout);
  }, [on]);
  useTicker(drift, 600, on);

  useEffect(() => {
    if (!on) sky.current?.replaceChildren();
  }, [on]);

  return <div ref={sky} className="drift-sky" aria-hidden="true" />;
}

type Bubble = { icon: IconName; who: string; what: string };

/** Made-up expenses for the hero: real ones would show people's spending to anyone looking at the screen. */
const BUBBLES: Bubble[] = [
  { icon: 'pizza', who: 'Ana', what: 'pizza night · €42.00' },
  { icon: 'train', who: 'Leo', what: 'train to Lyon · €118.50' },
  { icon: 'wine', who: 'Sam', what: 'aperitivo · €27.00' },
  { icon: 'cart', who: 'Marta', what: 'groceries · €63.10' },
  { icon: 'home', who: 'Leo', what: 'Airbnb, two nights · €340.00' },
  { icon: 'receipt', who: 'Ana', what: 'electricity bill · €58.40' },
  { icon: 'plane', who: 'Sam', what: 'flights to Porto · €210.00' },
  { icon: 'coffee', who: 'Marta', what: 'coffees · €6.80' },
  { icon: 'taxi', who: 'Ana', what: 'taxi home · €19.20' },
  { icon: 'cake', who: 'Leo', what: 'birthday cake · €24.00' },
  { icon: 'ticket', who: 'Sam', what: 'concert tickets · €75.00' },
  { icon: 'fuel', who: 'Marta', what: 'fuel · €52.30' }
];

/**
 * Expense pills rising through the hero, one after another. Put it first in
 * the hero: it stays between the hero's heading and its right edge.
 */
export function HeroBubbles() {
  const on = useAnimations();
  const sky = useRef<HTMLDivElement>(null);
  const next = useRef(0);

  const bubble = () => {
    const root = sky.current;
    if (!root) return;
    const b = BUBBLES[next.current++ % BUBBLES.length]!;
    const el = document.createElement('span');
    el.className = 'bubble';
    const e = document.createElement('span');
    e.className = coloured(b.icon) ? 'e e-light' : 'e';
    e.append(iconElement(b.icon));
    const who = document.createElement('b');
    who.textContent = b.who;
    el.append(e, who, ` ${b.what}`);
    const hero = root.getBoundingClientRect();
    const heading = root.parentElement?.querySelector('h1')?.getBoundingClientRect();
    const from = (heading ? heading.right - hero.left : 0) + 12;
    const to = hero.width - 330;
    el.style.left = `${to > from ? rnd(from, to) : rnd(10, Math.max(10, hero.width - 260))}px`;
    el.style.setProperty('--sway', `${rnd(-40, 40)}px`);
    el.style.setProperty('--dur', `${rnd(5, 7.5)}s`);
    spawn(root, el);
  };
  useTicker(bubble, 1400, on);

  useEffect(() => {
    if (!on) sky.current?.replaceChildren();
  }, [on]);

  return <div ref={sky} className="hero-sky" aria-hidden="true" />;
}

const pizza = iconParts('pizza');

/** The footer of the signed-out page, with the animations switch. */
export function Footer() {
  return (
    <footer className="footer">
      <span>
        Afterm<span className="rose">.at</span>
      </span>
      <AnimationsSwitch />
    </footer>
  );
}

/** The switch for the animations: a pizza that rolls across, in colour when on. */
export function AnimationsSwitch() {
  const on = useAnimations();
  return (
    <button className="switch" role="switch" aria-checked={on} onClick={() => setAnimations(!on)}>
      Animations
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
