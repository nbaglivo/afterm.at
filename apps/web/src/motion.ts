import { useSyncExternalStore } from 'react';

const KEY = 'afterm.animations';
const listeners = new Set<() => void>();
// The choice for this page, for when the browser keeps no storage.
let chosen: 'on' | 'off' | null = null;

function stored(): 'on' | 'off' | null {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'on' || v === 'off') return v;
  } catch {
    // No storage: fall back to this page's choice.
  }
  return chosen;
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The animations play unless turned off here, or, with no choice made, the system asks for reduced motion. */
export function animationsOn(): boolean {
  const choice = stored();
  return choice ? choice === 'on' : !reducedMotion();
}

export function setAnimations(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // No storage: the choice lasts until the page closes.
    chosen = on ? 'on' : 'off';
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useAnimations = () => useSyncExternalStore(subscribe, animationsOn);
