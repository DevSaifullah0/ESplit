// Money is always integer minor units held as bigint. Never use floats.
import { currencySymbol, getCurrency } from './currencies';
import { t } from '../i18n/t';

/** Largest amount the server accepts (fits exactly in a JS number / JSON). */
export const MAX_MINOR = 999_999_999_999_999n;

/**
 * Parses user input like "1,234.5" into minor units for a currency exponent.
 * Returns null for anything that is not a clean non-negative amount.
 * Never rounds: input with more decimals than the currency allows is rejected.
 */
export function parseAmount(input: string, exponent: number): bigint | null {
  const s = input.trim().replace(/[,\s]/g, '');
  const re = exponent === 0 ? /^\d+$/ : new RegExp(`^(\\d+)(?:\\.(\\d{0,${exponent}}))?$|^\\.(\\d{1,${exponent}})$`);
  const m = s.match(re);
  if (!m) {
    return null;
  }
  const whole = exponent === 0 ? m[0] : m[1] ?? '0';
  const frac = exponent === 0 ? '' : (m[2] ?? m[3] ?? '').padEnd(exponent, '0');
  const value = BigInt(whole) * 10n ** BigInt(exponent) + (frac ? BigInt(frac) : 0n);
  return value > MAX_MINOR ? null : value;
}

/** "123450" (exp 2) -> "1,234.50". Handles negatives. */
export function formatMinor(minor: bigint, exponent: number): string {
  const neg = minor < 0n;
  const abs = neg ? -minor : minor;
  const base = 10n ** BigInt(exponent);
  const whole = (abs / base).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = exponent > 0 ? '.' + (abs % base).toString().padStart(exponent, '0') : '';
  return `${neg ? '-' : ''}${whole}${frac}`;
}

/**
 * Amount with its currency symbol, e.g. "$1,234.50", "Rs 1,234.50",
 * "AED 1,234.50". Letter symbols get a space so they don't run into digits.
 */
export function formatMoney(minor: bigint, currency: string): string {
  const neg = minor < 0n;
  const amount = formatMinor(neg ? -minor : minor, getCurrency(currency).exponent);
  const symbol = currencySymbol(currency);
  const gap = /[A-Za-z]$/.test(symbol) ? ' ' : '';
  return `${neg ? '-' : ''}${symbol}${gap}${amount}`;
}

/** Minor units -> plain input text without grouping, e.g. 123450n -> "1234.50". */
export function minorToInput(minor: bigint, exponent: number): string {
  return formatMinor(minor, exponent).replace(/,/g, '');
}

/** Converts a server JSON number/string to bigint, rejecting non-integers. */
export function toMinor(value: number | string | bigint): bigint {
  if (typeof value === 'bigint') {
    return value;
  }
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new Error(`Unsafe minor amount: ${value}`);
  }
  return BigInt(value);
}

/**
 * Explains why amount text is unusable, or null if it's a valid positive
 * amount (or still empty: "required" is the form's job).
 */
export function amountProblem(input: string, exponent: number): string | null {
  const s = input.trim().replace(/[,\s]/g, '');
  if (!s) {
    return null;
  }
  const value = parseAmount(input, exponent);
  if (value !== null) {
    return value === 0n ? t('Enter an amount greater than 0.') : null;
  }
  const m = s.match(/^(\d*)(?:\.(\d*))?$/);
  if (!m || (!m[1] && !m[2])) {
    return exponent === 0 ? t('Enter a whole number, like 1200.') : t('Enter a number, like 12.50.');
  }
  if ((m[2] ?? '').length > exponent) {
    return exponent === 0
      ? t("This currency doesn't use decimals. Enter a whole number.")
      : exponent === 1
        ? t('Use at most 1 decimal place for this currency.')
        : t('Use at most {count} decimal places for this currency.', { count: exponent });
  }
  return t('That amount is too large.');
}
