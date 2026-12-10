// What a signed-in person may use, decided from the server's answer
// (get_my_entitlements). Pure functions, so they can be tested and used offline.
//
// The server is the authority: history, exports and receipt allowances are
// enforced there again. These checks only decide what the app shows. A cached
// answer is trusted for a limited time (cache_hours) and every expiry date is
// re-checked against the device clock, so going offline can't stretch a plan,
// and a cache that is too old (or from the future) counts as free.

import { PREMIUM_ENABLED } from '../config/premium';

export type PlanEntitlement = 'individual' | 'group';
export type BillingPeriod = 'monthly' | 'yearly';
export type SubscriptionStatus = 'active' | 'cancelled' | 'grace_period' | 'billing_issue' | 'paused' | 'expired' | 'refunded';

export type SubscriptionInfo = {
  product_id: string;
  entitlement: PlanEntitlement;
  billing_period: BillingPeriod | null;
  store: string;
  status: SubscriptionStatus;
  expires_at: string | null;
  grace_expires_at: string | null;
  will_renew: boolean;
  /** Granted access when the server answered. */
  active: boolean;
  assigned_group_id: string | null;
};

export type Entitlements = {
  server_time: string;
  cache_hours: number;
  trial_ends_at: string | null;
  individual_source: 'subscription' | 'trial' | null;
  subscriptions: SubscriptionInfo[];
  premium_groups: string[];
  limits: { free_history_months: number; free_receipts_per_month: number; premium_receipts_per_month: number };
  receipts_this_month: number;
};

/** What the app stores: the server's answer, whose it is, and when it arrived (device clock). */
export type CachedEntitlements = Entitlements & { user_id: string; fetched_at: string };

/**
 * Every paid capability. "personal" features need the person's own Premium (or
 * trial); "group" features are also unlocked inside a group with Group Premium.
 */
export const FEATURES = {
  insights_extended: 'personal',
  export_personal: 'personal',
  history_unlimited: 'group',
  export_group: 'group',
  receipts_plus: 'group',
  insights_group: 'group',
} as const;
export type Feature = keyof typeof FEATURES;

/** Tolerated device-clock skew when judging the cache's age. */
const SKEW_MS = 5 * 60_000;

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);

/** The cache may be used: it belongs to this user and is neither too old nor from the future. */
export function cacheUsable(c: CachedEntitlements | null, userId: string | null, now: number): c is CachedEntitlements {
  if (!c || !userId || c.user_id !== userId) {
    return false;
  }
  const at = time(c.fetched_at);
  return Number.isFinite(at) && at <= now + SKEW_MS && now < at + c.cache_hours * 3_600_000;
}

/** A subscription still grants access at `now` (server said active, and its dates still hold). */
export function subscriptionLive(s: SubscriptionInfo, now: number): boolean {
  if (!s.active || s.status === 'refunded' || s.status === 'paused') {
    return false;
  }
  if (s.expires_at === null) {
    return true;
  }
  const until = Math.max(time(s.expires_at), time(s.grace_expires_at) || 0);
  return Number.isFinite(until) && until > now;
}

export function trialLive(e: Entitlements, now: number): boolean {
  const end = time(e.trial_ends_at);
  return Number.isFinite(end) && end > now;
}

/** Where the person's own Premium comes from right now, if anywhere. */
export function individualSource(e: Entitlements | null, now: number): 'subscription' | 'trial' | null {
  if (!e) {
    return null;
  }
  if (e.subscriptions.some(s => s.entitlement === 'individual' && subscriptionLive(s, now))) {
    return 'subscription';
  }
  return trialLive(e, now) ? 'trial' : null;
}

/** Group Premium as of the server's answer; the buyer's own subscription is re-checked by date. */
export function groupPremium(e: Entitlements | null, groupId: string | undefined, now: number): boolean {
  if (!e || !groupId || !e.premium_groups.includes(groupId)) {
    return false;
  }
  const own = e.subscriptions.find(s => s.entitlement === 'group' && s.assigned_group_id === groupId);
  return own ? subscriptionLive(own, now) : true;
}

/** Whether a feature is available (pass the group for group features). */
export function canUse(feature: Feature, e: Entitlements | null, now: number, groupId?: string): boolean {
  if (!PREMIUM_ENABLED || individualSource(e, now)) {
    return true;
  }
  return FEATURES[feature] === 'group' && groupPremium(e, groupId, now);
}

/** Receipt uploads left this month in a group (the server enforces the same limit). */
export function receiptsLeft(e: Entitlements | null, now: number, groupId?: string): number {
  if (!e) {
    return 0;
  }
  const limit = canUse('receipts_plus', e, now, groupId) ? e.limits.premium_receipts_per_month : e.limits.free_receipts_per_month;
  return Math.max(0, limit - e.receipts_this_month);
}

/** First visible expense date (YYYY-MM-DD) for a free reader of a group; null = everything. */
export function historyFloor(e: Entitlements | null, now: number, groupId?: string): string | null {
  if (canUse('history_unlimited', e, now, groupId)) {
    return null;
  }
  const months = e?.limits.free_history_months ?? 3;
  const d = new Date(now);
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (months - 1), 1));
  return first.toISOString().slice(0, 10);
}

/** Whole days left in the free trial (0 when over). */
export function trialDaysLeft(e: Entitlements | null, now: number): number {
  const end = time(e?.trial_ends_at);
  return Number.isFinite(end) && end > now ? Math.ceil((end - now) / 86_400_000) : 0;
}

/** The person's most relevant subscription of a kind (live first, then latest). */
export function currentSubscription(e: Entitlements | null, kind: PlanEntitlement, now: number): SubscriptionInfo | null {
  const subs = (e?.subscriptions ?? []).filter(s => s.entitlement === kind);
  const live = subs.filter(s => subscriptionLive(s, now));
  const pick = (live.length ? live : subs).sort((a, b) => (time(b.expires_at) || Infinity) - (time(a.expires_at) || Infinity));
  return pick[0] ?? null;
}
