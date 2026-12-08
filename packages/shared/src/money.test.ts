import { describe, expect, it } from 'vitest';
import { AmountError, currencyDecimals, formatAmount, isCurrency, parseAmount } from './money.ts';

describe('currencies', () => {
  it('knows ISO 4217 decimals', () => {
    expect(currencyDecimals('EUR')).toBe(2);
    expect(currencyDecimals('USD')).toBe(2);
    expect(currencyDecimals('JPY')).toBe(0);
    expect(currencyDecimals('KWD')).toBe(3);
  });

  it('rejects unknown, lowercase and malformed codes', () => {
    expect(isCurrency('EUR')).toBe(true);
    expect(isCurrency('XYZ')).toBe(false);
    expect(isCurrency('eur')).toBe(false);
    expect(isCurrency('EURO')).toBe(false);
    expect(() => currencyDecimals('XYZ')).toThrow(/unknown currency/i);
  });
});

describe('parseAmount', () => {
  it('says why an amount is refused, by code', () => {
    const codeOf = (input: string, currency: string) => {
      try {
        parseAmount(input, currency);
      } catch (e) {
        return e instanceof AmountError ? { code: e.code, params: e.params } : 'not an AmountError';
      }
    };
    expect(codeOf('abc', 'EUR')).toEqual({ code: 'NotAnAmount', params: {} });
    expect(codeOf('1.5', 'JPY')).toEqual({ code: 'TooManyDecimals', params: { currency: 'JPY', decimals: 0 } });
    expect(codeOf('99999999999999999999', 'EUR')).toEqual({ code: 'AmountTooLarge', params: {} });
  });

  it('parses to minor units with the currency decimals', () => {
    expect(parseAmount('10', 'EUR')).toBe(1000);
    expect(parseAmount('10.5', 'EUR')).toBe(1050);
    expect(parseAmount('3,34', 'EUR')).toBe(334);
    expect(parseAmount('1500', 'JPY')).toBe(1500);
    expect(parseAmount('1.234', 'KWD')).toBe(1234);
    expect(parseAmount(' 0.01 ', 'USD')).toBe(1);
  });

  it('rejects more decimals than the currency has', () => {
    expect(() => parseAmount('1.5', 'JPY')).toThrow();
    expect(() => parseAmount('1.001', 'EUR')).toThrow();
  });

  it('rejects garbage, negatives and unknown currencies', () => {
    expect(() => parseAmount('abc', 'EUR')).toThrow();
    expect(() => parseAmount('-1', 'EUR')).toThrow();
    expect(() => parseAmount('', 'EUR')).toThrow();
    expect(() => parseAmount('1', 'XYZ')).toThrow();
  });

  it('rejects amounts beyond safe integers', () => {
    expect(() => parseAmount('99999999999999999999', 'EUR')).toThrow();
  });
});

describe('formatAmount', () => {
  it('formats minor units with the currency decimals', () => {
    expect(formatAmount(334, 'EUR')).toBe('3.34 EUR');
    expect(formatAmount(5, 'EUR')).toBe('0.05 EUR');
    expect(formatAmount(1500, 'JPY')).toBe('1500 JPY');
    expect(formatAmount(1234, 'KWD')).toBe('1.234 KWD');
    expect(formatAmount(-250, 'USD')).toBe('-2.50 USD');
  });
});
