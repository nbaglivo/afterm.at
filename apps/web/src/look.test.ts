import { describe, expect, it } from 'vitest';
import { CURRENCY_LOCALE, currencySymbol, money, monthName, shortDate } from './look.ts';

const plain = (s: string) => s.replace(/\s/g, ' ');

describe('money', () => {
  it('formats in the currency own convention, whatever the UI language', () => {
    expect(money(123450, 'USD')).toBe('$1,234.50');
    expect(plain(money(123450, 'ARS'))).toBe('$ 1.234,50');
    expect(plain(money(543, 'EUR'))).toBe('5,43 €');
  });

  it('maps the known currencies to their locale and others to English', () => {
    expect(CURRENCY_LOCALE).toEqual({ USD: 'en-US', ARS: 'es-AR', EUR: 'es-ES' });
    expect(money(500, 'JPY')).toBe('¥500');
    expect(money(1500, 'GBP')).toBe('£15.00');
  });

  it('keeps the currency decimals', () => {
    expect(plain(money(1234, 'KWD'))).toBe('KWD 1.234');
  });

  it('gives the symbol on its own', () => {
    expect(currencySymbol('USD')).toBe('$');
    expect(currencySymbol('ARS')).toBe('$');
    expect(currencySymbol('EUR')).toBe('€');
  });
});

describe('dates', () => {
  const d = new Date(2026, 11, 8, 12);
  it('names the month and day in the UI locale', () => {
    expect(monthName('en', d)).toBe('December');
    expect(monthName('es-AR', d)).toBe('diciembre');
    expect(shortDate(d.toISOString(), 'en')).toBe('Dec 08');
    expect(plain(shortDate(d.toISOString(), 'es-AR'))).toBe('8 dic');
  });
});
