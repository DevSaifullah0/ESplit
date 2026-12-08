// ESplit Premium state for the signed-in account: the server's entitlements,
// cached on the device for offline use (with an expiry, see domain/entitlements),
// refreshed on sign-in, on returning to the app and after purchases.
//
// This only decides what the app shows. The server enforces history, exports
// and receipt limits itself, so editing local state unlocks nothing.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { readCache, writeCache } from '../data/cache';
import { getLocalDb } from '../data/localDb';
import { fetchEntitlements, syncSubscription, trackEvent } from '../data/premium';
import { identify, purchasesAvailable } from '../data/purchases';
import {
  cacheUsable, CachedEntitlements, canUse, Entitlements, Feature, individualSource, PlanEntitlement,
  subscriptionLive, trialDaysLeft,
} from '../domain/entitlements';
import { useAuth } from './auth';
import { onInvalidate } from './invalidate';

const CACHE_KEY = 'premium';
const REFRESH_GAP_MS = 60_000;

/** Product analytics events (allow-listed on the server too). Never pass amounts, names or titles. */
export type AnalyticsEvent =
  | 'paywall_viewed' | 'premium_feature_locked' | 'upgrade_clicked'
  | 'subscription_purchase_started' | 'subscription_purchase_completed' | 'subscription_purchase_failed'
  | 'subscription_purchase_cancelled' | 'subscription_restored' | 'group_premium_viewed'
  | 'group_premium_assigned' | 'premium_feature_used' | 'export_created';

/** Fire-and-forget analytics; failures never affect the app. */
export function track(name: AnalyticsEvent, props: Record<string, string | number | boolean> = {}): void {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
    return;
  }
  trackEvent(name, props, Platform.OS).catch(() => {});
}

type PremiumState = {
  /** Entitlements that may be trusted right now, or null (treated as free). */
  ent: Entitlements | null;
  /** True until the first answer (cached or fresh) is known. */
  loading: boolean;
  can: (feature: Feature, groupId?: string) => boolean;
  source: 'subscription' | 'trial' | null;
  trialDaysLeft: number;
  purchasesAvailable: boolean;
  refresh: () => Promise<void>;
  /**
   * After the store reports a purchase or restore: asks the server to verify it
   * with RevenueCat, then re-reads entitlements. Retries briefly while the store
   * finishes. Resolves true once the server grants the plan.
   */
  confirmPurchase: (kind: PlanEntitlement | null) => Promise<boolean>;
};

const Ctx = createContext<PremiumState | null>(null);

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

export function PremiumProvider({ children }: { children: React.ReactNode }) {
  const { userId } = useAuth();
  const [cached, setCached] = useState<CachedEntitlements | null>(null);
  const [loading, setLoading] = useState(true);
  const [, setTick] = useState(0);
  const lastFetch = useRef(0);
  const userRef = useRef(userId);
  userRef.current = userId;

  const load = useCallback(async (force = false): Promise<CachedEntitlements | null> => {
    const uid = userRef.current;
    if (!uid || (!force && Date.now() - lastFetch.current < REFRESH_GAP_MS)) {
      return null;
    }
    lastFetch.current = Date.now();
    try {
      const fresh: CachedEntitlements = { ...(await fetchEntitlements()), user_id: uid, fetched_at: new Date().toISOString() };
      if (userRef.current !== uid) {
        return null;
      }
      setCached(fresh);
      await writeCache(await getLocalDb(), uid, CACHE_KEY, fresh).catch(() => {});
      return fresh;
    } catch {
      // Offline or server trouble: keep whatever cache is still valid.
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  // Account changes: point RevenueCat at it, show the cached answer, then fetch.
  useEffect(() => {
    let cancelled = false;
    setCached(null);
    setLoading(true);
    lastFetch.current = 0;
    identify(userId).catch(() => {});
    if (!userId) {
      setLoading(false);
      return;
    }
    (async () => {
      const c = await readCache<CachedEntitlements>(await getLocalDb(), userId, CACHE_KEY).catch(() => null);
      if (!cancelled && c) {
        setCached(c);
        setLoading(false);
      }
      if (!cancelled) {
        await load(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, load]);

  useEffect(() => {
    const app = AppState.addEventListener('change', s => s === 'active' && load());
    const off = onInvalidate(prefix => {
      if (prefix === '' || prefix.startsWith('premium') || prefix.startsWith('group')) {
        load(true);
      }
    });
    // Re-evaluate once a minute so a trial or period ending is reflected without a restart.
    const timer = setInterval(() => setTick(n => n + 1), 60_000);
    return () => {
      app.remove();
      off();
      clearInterval(timer);
    };
  }, [load]);

  const confirmPurchase = useCallback(async (kind: PlanEntitlement | null) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      await syncSubscription().catch(() => {});
      const fresh = await load(true);
      const now = Date.now();
      const granted = fresh?.subscriptions.some(s => (kind === null || s.entitlement === kind) && subscriptionLive(s, now));
      if (granted) {
        return true;
      }
      await wait(1500 * (attempt + 1));
    }
    return false;
  }, [load]);

  const now = Date.now();
  const ent = cacheUsable(cached, userId, now) ? cached : null;
  const value = useMemo<PremiumState>(
    () => ({
      ent,
      loading,
      can: (feature, groupId) => canUse(feature, ent, Date.now(), groupId),
      source: individualSource(ent, now),
      trialDaysLeft: trialDaysLeft(ent, now),
      purchasesAvailable: purchasesAvailable(),
      refresh: () => load(true).then(() => {}),
      confirmPurchase,
    }),
    // `now` changes every render; the minute tick re-renders consumers when time passes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ent, loading, load, confirmPurchase, Math.floor(now / 60_000)],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePremium(): PremiumState {
  const v = useContext(Ctx);
  if (!v) {
    throw new Error('usePremium outside PremiumProvider');
  }
  return v;
}
