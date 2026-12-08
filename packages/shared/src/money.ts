// ISO 4217 active codes and their minor-unit decimals.
const ZERO = 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF';
const THREE = 'BHD IQD JOD KWD LYD OMR TND';
const FOUR = 'CLF UYW';
const TWO =
  'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD BTN BWP BYN BZD ' +
  'CAD CDF CHE CHF CHW CNY COP COU CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP ' +
  'GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK ' +
  'LBP LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO ' +
  'NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD SHP SLE SOS ' +
  'SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD USN UYU UZS VED VES WST ' +
  'XCD XCG YER ZAR ZMW ZWG';

const DECIMALS: ReadonlyMap<string, number> = new Map([
  ...ZERO.split(' ').map((c) => [c, 0] as const),
  ...TWO.split(' ').map((c) => [c, 2] as const),
  ...THREE.split(' ').map((c) => [c, 3] as const),
  ...FOUR.split(' ').map((c) => [c, 4] as const)
]);

export const CURRENCIES: readonly string[] = [...DECIMALS.keys()].sort();

export function isCurrency(code: string): boolean {
  return DECIMALS.has(code);
}

export function currencyDecimals(code: string): number {
  const decimals = DECIMALS.get(code);
  if (decimals === undefined) throw new Error(`Unknown currency: ${code}`);
  return decimals;
}

/** Why an amount was refused: a stable code to translate, with what the text needs. */
export class AmountError extends Error {
  readonly code: 'NotAnAmount' | 'TooManyDecimals' | 'AmountTooLarge';
  readonly params: Record<string, string | number>;
  constructor(code: AmountError['code'], message: string, params: Record<string, string | number> = {}) {
    super(message);
    this.code = code;
    this.params = params;
    this.name = 'AmountError';
  }
}

/** Parses a decimal string ("10.5" or "10,5") into minor units of `currency`. */
export function parseAmount(input: string, currency: string): number {
  const decimals = currencyDecimals(currency);
  const match = /^(\d+)(?:[.,](\d+))?$/.exec(input.trim());
  if (!match) throw new AmountError('NotAnAmount', `Not an amount: "${input}"`);
  const whole = match[1]!;
  const fraction = match[2] ?? '';
  if (fraction.length > decimals) {
    throw new AmountError('TooManyDecimals', `${currency} has ${decimals} decimal${decimals === 1 ? '' : 's'}`, {
      currency,
      decimals
    });
  }
  const minor = BigInt(whole + fraction.padEnd(decimals, '0'));
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) throw new AmountError('AmountTooLarge', 'Amount too large');
  return Number(minor);
}

/** Formats minor units of `currency` as "3.34 EUR". */
export function formatAmount(minor: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  const sign = minor < 0 ? '-' : '';
  const digits = String(Math.abs(minor)).padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = decimals ? `.${digits.slice(digits.length - decimals)}` : '';
  return `${sign}${whole}${fraction} ${currency}`;
}
