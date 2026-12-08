import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { animationsOn } from './motion.ts';

const WORD = [...'Afterm.at'];
/** Where ".at" starts: those letters melt into the mint circle, the rest into the pink one. */
const SPLIT = 6;
const DURATION = 900;
const INK = [42, 36, 56];
const ROSE = [196, 48, 94];
const PINK = [255, 199, 218];
const MINT = [189, 233, 217];

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(lerp(v, b[i] ?? v, t)))})`;

type Geometry = {
  cx: number;
  cy: number;
  r: number;
  fs: number;
  letters: { x: number; y: number; tx: number; delay: number }[];
};

type Props = {
  /** Whether it rests as the mark rather than the name. */
  melted: boolean;
  /** The box the mark fills when melted, as a 32-unit LogoMark; without it the mark sits over the middle of the name. */
  target?: () => Element | null;
  /** Starts as the mark and melts out into the name once, on mount. */
  intro?: boolean;
};

/**
 * The name, Afterm.at, which can melt into the mark: the letters slide into two
 * growing circles while an SVG filter blobs them together, and back again.
 */
export function Wordmark({ melted, target, intro = false }: Props) {
  const filterId = `wm${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const root = useRef<HTMLSpanElement>(null);
  const goo = useRef<HTMLSpanElement>(null);
  const blur = useRef<SVGFEGaussianBlurElement>(null);
  const circles = useRef<(HTMLSpanElement | null)[]>([]);
  const lens = useRef<SVGSVGElement>(null);
  const letters = useRef<(HTMLSpanElement | null)[]>([]);
  const state = useRef({ t: -1, raf: 0, timer: 0, geo: null as Geometry | null });
  const targetRef = useRef(target);
  targetRef.current = target;

  const measure = (): Geometry | null => {
    const box = goo.current?.getBoundingClientRect();
    if (!box) return null;
    const fs = parseFloat(getComputedStyle(goo.current!).fontSize) || 28;
    const mark = targetRef.current?.()?.getBoundingClientRect();
    const cx = mark ? mark.left + mark.width / 2 - box.left : box.width / 2;
    const cy = mark ? mark.top + mark.height / 2 - box.top : box.height / 2;
    const r = ((mark?.width || fs * 1.15) * 8.5) / 32;
    const h = (r * 8) / 17;
    const spans = letters.current.map((el, i) => {
      const x = el ? el.offsetLeft + el.offsetWidth / 2 : 0;
      const y = el ? el.offsetTop + el.offsetHeight / 2 : 0;
      return { x, y, tx: i < SPLIT ? cx - h : cx + h };
    });
    const far = Math.max(1, ...spans.map((s) => Math.abs(s.x - s.tx)));
    return { cx, cy, r, fs, letters: spans.map((s) => ({ ...s, delay: 0.3 * (1 - Math.abs(s.x - s.tx) / far) })) };
  };

  const paint = (t: number) => {
    const g = state.current.geo;
    const el = root.current;
    if (!g || !el) return;
    el.dataset.melt = t <= 0 ? 'text' : t >= 1 ? 'mark' : 'moving';
    const moving = t > 0 && t < 1;
    goo.current!.style.filter = moving ? `url(#${filterId})` : '';
    blur.current?.setAttribute('stdDeviation', String(Math.max(g.fs * 0.04, g.fs * 0.15 * Math.sin(Math.PI * t))));
    const h = (g.r * 8) / 17;
    const cr = g.r * ease(seg(t, 0.1, 0.75));
    circles.current.forEach((c, i) => {
      if (!c) return;
      Object.assign(c.style, {
        width: `${2 * cr}px`,
        height: `${2 * cr}px`,
        left: `${g.cx + (i ? h : -h) - cr}px`,
        top: `${g.cy - cr}px`
      });
    });
    if (lens.current) {
      const w = (g.r * 32) / 8.5;
      Object.assign(lens.current.style, {
        width: `${w}px`,
        height: `${w}px`,
        left: `${g.cx - w / 2}px`,
        top: `${g.cy - w / 2}px`,
        opacity: String(seg(t, 0.8, 1))
      });
    }
    letters.current.forEach((span, i) => {
      const l = g.letters[i];
      if (!span || !l) return;
      const q = ease(seg(t, l.delay, l.delay + 0.55));
      if (q === 0) {
        Object.assign(span.style, { transform: '', color: '', opacity: '' });
        return;
      }
      const from = i < SPLIT ? INK : ROSE;
      Object.assign(span.style, {
        transform: `translate(${(l.tx - l.x) * q}px, ${(g.cy - l.y) * q}px) scale(${1 - 0.7 * q})`,
        color: mix(from, i < SPLIT ? PINK : MINT, seg(q, 0, 0.6)),
        opacity: q >= 1 ? '0' : ''
      });
    });
  };

  const go = (to: number, delay = 0) => {
    const s = state.current;
    cancelAnimationFrame(s.raf);
    clearTimeout(s.timer);
    s.geo = measure();
    if (s.t < 0 || !animationsOn() || typeof requestAnimationFrame !== 'function') {
      s.t = to;
      paint(to);
      return;
    }
    const from = s.t;
    const dur = DURATION * Math.abs(to - from);
    s.timer = window.setTimeout(() => {
      s.geo = measure();
      let start: number | null = null;
      const step = (now: number) => {
        start ??= now;
        const k = dur ? clamp((now - start) / dur) : 1;
        s.t = lerp(from, to, k);
        paint(s.t);
        if (k < 1) s.raf = requestAnimationFrame(step);
      };
      s.raf = requestAnimationFrame(step);
    }, delay);
  };

  useLayoutEffect(() => {
    const s = state.current;
    if (s.t < 0) {
      go(intro ? 1 : melted ? 1 : 0);
      if (!intro) return;
      const fonts = typeof document !== 'undefined' && document.fonts ? document.fonts.ready : Promise.resolve();
      let live = true;
      fonts.then(() => live && go(melted ? 1 : 0, 250));
      return () => {
        live = false;
      };
    }
    go(melted ? 1 : 0);
  }, [melted]);

  useEffect(() => {
    const s = state.current;
    return () => {
      cancelAnimationFrame(s.raf);
      clearTimeout(s.timer);
    };
  }, []);

  return (
    <span ref={root} className="wm" role="img" aria-label="Afterm.at">
      <svg className="wm-defs" aria-hidden="true" focusable="false">
        <filter id={filterId} x="-25%" y="-50%" width="150%" height="200%" colorInterpolationFilters="sRGB">
          <feGaussianBlur ref={blur} in="SourceGraphic" stdDeviation="0" result="b" />
          <feColorMatrix in="b" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" />
        </filter>
      </svg>
      <span ref={goo} className="wm-goo" aria-hidden="true">
        {WORD.map((ch, i) => (
          <span
            key={i}
            ref={(el) => {
              letters.current[i] = el;
            }}
            className={i < SPLIT ? 'wm-l' : 'wm-l at'}
          >
            {ch}
          </span>
        ))}
        {[0, 1].map((i) => (
          <span
            key={i}
            ref={(el) => {
              circles.current[i] = el;
            }}
            className={i ? 'wm-c mint' : 'wm-c pink'}
          />
        ))}
      </span>
      <svg ref={lens} className="wm-lens" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <path d="M16 8.6a8.5 8.5 0 0 1 0 14.8 8.5 8.5 0 0 1 0-14.8z" fill="#2A2438" />
      </svg>
    </span>
  );
}
