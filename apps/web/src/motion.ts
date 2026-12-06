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

/** The emoji animations play unless turned off here, or, with no choice made, the system asks for reduced motion. */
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

const EMOJI: [RegExp, string][] = [
  [/pizza/, '🍕'],
  [/sushi|ramen/, '🍣'],
  [/taco|burrito|mexican/, '🌮'],
  [/burger/, '🍔'],
  [/beer|pub|bar\b/, '🍻'],
  [/wine|vino|verm(u|outh)|aperitivo|drinks?|cocktail/, '🍷'],
  [/coffee|caf[eé]|espresso/, '☕'],
  [/breakfast|brunch|croissant|bakery/, '🥐'],
  [/ice cream|gelato/, '🍦'],
  [/cake|birthday/, '🎂'],
  [/ski|lift pass|snowboard/, '🎿'],
  [/dinner|lunch|restaurant|meal|food|snack/, '🍝'],
  [/grocer|supermarket|shop|market/, '🛒'],
  [/taxi|uber|cab\b|lyft/, '🚕'],
  [/train|rail/, '🚆'],
  [/flight|plane|airport/, '✈️'],
  [/fuel|gas|petrol|diesel/, '⛽'],
  [/car\b|rental|parking/, '🚗'],
  [/bus\b|metro|subway|tram|ticket/, '🎟️'],
  [/hotel|airbnb|hostel|apartment/, '🏨'],
  [/rent\b/, '🏠'],
  [/electric|power|energy/, '💡'],
  [/water/, '💧'],
  [/internet|wifi|phone/, '📶'],
  [/laundry/, '🧺'],
  [/clean|toilet|paper/, '🧻'],
  [/museum|concert|cinema|movie|show/, '🎭'],
  [/climb|gym|bowling/, '🧗'],
  [/gift|present/, '🎁']
];

/** An emoji for an expense, guessed from its title. */
export function emojiFor(title: string): string {
  const t = title.toLowerCase();
  return EMOJI.find(([re]) => re.test(t))?.[1] ?? '🧾';
}

/** Every emoji above, for the login's drift. */
export const ALL_EMOJI = [...new Set(EMOJI.map(([, e]) => e))];
