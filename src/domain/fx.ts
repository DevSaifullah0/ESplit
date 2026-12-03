// Display-only currency conversion. Recorded amounts, balances and payments
// always stay in their own currency; this only estimates what an amount is
// worth in the viewer's currency at a recent market rate.
import { getCurrency } from './currencies';

/** Market rates: units of each currency per 1 unit of `base`. */
export type Rates = { base: string; rates: Record<string, number>; updatedAt: number };

/**
 * `minor` units of `from` expressed in minor units of `rates.base`, rounded,
 * or null when either rate is missing.
 */
export function convertMinor(minor: bigint, from: string, rates: Rates): bigint | null {
  const perBase = from === rates.base ? 1 : rates.rates[from];
  if (!perBase || !Number.isFinite(perBase) || perBase <= 0) {
    return null;
  }
  const major = Number(minor) / 10 ** getCurrency(from).exponent;
  const value = Math.round((major / perBase) * 10 ** getCurrency(rates.base).exponent);
  return Number.isFinite(value) ? BigInt(value) : null;
}

/** Parses an open.er-api.com /v6/latest response; null if it isn't one. */
export function parseRates(body: unknown, base: string): Rates | null {
  const b = body as { result?: string; base_code?: string; rates?: Record<string, unknown>; time_last_update_unix?: number };
  if (!b || b.result !== 'success' || b.base_code !== base || !b.rates || typeof b.time_last_update_unix !== 'number') {
    return null;
  }
  const rates: Record<string, number> = {};
  for (const [code, v] of Object.entries(b.rates)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      rates[code] = v;
    }
  }
  return { base, rates, updatedAt: b.time_last_update_unix * 1000 };
}
