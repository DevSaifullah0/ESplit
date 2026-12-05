// Market exchange rates for the signed-in user's default currency, used only
// to show "≈" estimates beside amounts recorded in other currencies.
// The rate service gets nothing but a currency code. Rates are kept in the
// local kv table so estimates still show offline, with the rate's date.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getLocalDb } from '../data/localDb';
import { fetchWithTimeout } from '../data/supabase';
import { DEFAULT_CURRENCY } from '../domain/currencies';
import { convertMinor, parseRates, Rates } from '../domain/fx';
import { formatMoney } from '../domain/money';
import { useAuth } from './auth';
import { t } from '../i18n/t';

/** Ask for fresh rates at most this often (the source updates daily). */
const REFRESH_MS = 60 * 60 * 1000;

type Fx = { home: string; rates: Rates | null };
const FxContext = createContext<Fx>({ home: DEFAULT_CURRENCY, rates: null });

const key = (base: string) => `fx:${base}`;

async function readSaved(base: string): Promise<{ rates: Rates; fetchedAt: number } | null> {
  const db = await getLocalDb();
  const { rows } = await db.execute('select value from kv where key = ?', [key(base)]);
  try {
    return rows[0] ? JSON.parse(String(rows[0].value)) : null;
  } catch {
    return null;
  }
}

async function save(rates: Rates, fetchedAt: number): Promise<void> {
  const db = await getLocalDb();
  await db.execute('insert or replace into kv (key, value) values (?, ?)', [key(rates.base), JSON.stringify({ rates, fetchedAt })]);
}

export function FxProvider({ children }: { children: React.ReactNode }) {
  const home = useAuth().profile?.default_currency ?? DEFAULT_CURRENCY;
  const [rates, setRates] = useState<Rates | null>(null);
  const fetchedAt = useRef(0);

  const load = useCallback(
    async (base: string) => {
      if (fetchedAt.current === 0) {
        const saved = await readSaved(base).catch(() => null);
        if (saved?.rates.base === base) {
          setRates(saved.rates);
          fetchedAt.current = saved.fetchedAt;
        }
      }
      if (Date.now() - fetchedAt.current < REFRESH_MS) {
        return;
      }
      try {
        const res = await fetchWithTimeout(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`);
        const fresh = res.ok ? parseRates(await res.json(), base) : null;
        if (fresh) {
          fetchedAt.current = Date.now();
          setRates(fresh);
          await save(fresh, fetchedAt.current);
        }
      } catch {
        // Offline or the service is down: keep the saved rates (or none) and try again later.
      }
    },
    [],
  );

  useEffect(() => {
    fetchedAt.current = 0;
    setRates(null);
    load(home);
    const sub = AppState.addEventListener('change', s => s === 'active' && load(home));
    return () => sub.remove();
  }, [home, load]);

  const value = useMemo(() => ({ home, rates: rates?.base === home ? rates : null }), [home, rates]);
  return <FxContext.Provider value={value}>{children}</FxContext.Provider>;
}

export const useFx = () => useContext(FxContext);

/**
 * "≈ Rs 1,397,500" for an amount in another currency, or null when it's
 * already in the viewer's currency or no rate is available.
 */
export function approx(minor: bigint, currency: string, fx: Fx): string | null {
  if (currency === fx.home || !fx.rates) {
    return null;
  }
  const v = convertMinor(minor < 0n ? -minor : minor, currency, fx.rates);
  return v === null ? null : `≈ ${formatMoney(v, fx.home)}`;
}

/**
 * `minor` of `currency` in the viewer's currency: exact when it already is,
 * converted at the market rate otherwise, null when no rate is available.
 */
export function toHome(minor: bigint, currency: string, fx: Fx): bigint | null {
  if (currency === fx.home) {
    return minor;
  }
  if (!fx.rates) {
    return null;
  }
  const v = convertMinor(minor < 0n ? -minor : minor, currency, fx.rates);
  return v === null ? null : minor < 0n ? -v : v;
}

export function useApprox(minor: bigint, currency: string): string | null {
  return approx(minor, currency, useFx());
}

/** One line saying where "≈" figures come from, for screens showing another currency. */
export function useRateNote(currency: string): string | null {
  const { home, rates } = useFx();
  if (currency === home || !rates || !rates.rates[currency]) {
    return null;
  }
  const day = new Date(rates.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return t('≈ {currency} at the {date} market rate.', { currency: home, date: day });
}
