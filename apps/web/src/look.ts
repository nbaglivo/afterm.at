import { currencyDecimals } from '@afterm.at/shared/money';

/**
 * Money follows its currency's own convention, not the UI language: USD is
 * "$1,234.50" even in Spanish. Currencies not listed use English.
 */
export const CURRENCY_LOCALE: Record<string, string> = { USD: 'en-US', ARS: 'es-AR', EUR: 'es-ES' };
const currencyLocale = (currency: string) => CURRENCY_LOCALE[currency] ?? 'en';

/**
 * Minor units with the code first, so USD and ARS never both read "$":
 * "USD 1,234.50", "ARS 1.234,50", "EUR 54,30", "JPY 500".
 */
export function money(minor: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  const number = new Intl.NumberFormat(currencyLocale(currency), {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  })
    .formatToParts(minor / 10 ** decimals)
    .filter((p) => p.type !== 'currency' && p.type !== 'literal')
    .map((p) => p.value)
    .join('');
  return `${currency} ${number}`;
}

/** The currency's symbol on its own, for the big amount field. */
export function currencySymbol(currency: string): string {
  return (
    new Intl.NumberFormat(currencyLocale(currency), { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
      .formatToParts(0)
      .find((p) => p.type === 'currency')?.value ?? currency
  );
}

/** Card and dot colours, picked by position so neighbours differ. */
export const CARD = ['#FFE4EE', '#DDF4EB', '#ECE6FF', '#FFE8D9'] as const;
export const DOT = ['#FFC7DA', '#BDE9D9', '#D7CCFF', '#FFD6BC'] as const;
export const pick = <T>(palette: readonly T[], index: number): T => palette[(index < 0 ? 0 : index) % palette.length]!;

type People = Record<string, string | null | undefined>;

/** A short name: `you` (in the UI language), the handle's first label ("alice" for alice.bsky.social), else a short DID. */
export function shortName(did: string, people: People, me?: string, you = 'You'): string {
  if (did === me) return you;
  const handle = people[did];
  return handle ? handle.split('.')[0]! : `${did.slice(8, 14)}…`;
}

export function initials(did: string, people: People): string {
  const handle = people[did];
  const base = handle ? handle.replace(/[^a-z0-9]/gi, '') : did.slice(8);
  return base.slice(0, 2).toUpperCase();
}

/** "You, alice and bob": me first, then the others in order, with the UI language's words. */
export function namesList(dids: string[], people: People, me: string, words = { you: 'You', and: 'and' }): string {
  const names = [...dids.filter((d) => d === me), ...dids.filter((d) => d !== me)].map((d) =>
    shortName(d, people, me, words.you)
  );
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} ${words.and} ${names.at(-1)}`;
}

/** "Dec 08" or "8 dic", in the UI locale (a two-digit day reads "08-dic" in Spanish). */
export const shortDate = (iso: string, locale: string) =>
  new Date(iso).toLocaleDateString(locale, { month: 'short', day: locale.startsWith('en') ? '2-digit' : 'numeric' });
export const monthName = (locale: string, d = new Date()) => d.toLocaleDateString(locale, { month: 'long' });
export const monthStart = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), 1).toISOString();

/** Per-currency amounts, largest first. */
export const byMagnitude = (amounts: Record<string, number>) =>
  Object.entries(amounts)
    .filter(([, v]) => v !== 0)
    .sort(([, x], [, y]) => Math.abs(y) - Math.abs(x));
