// These tests cover Premium switched on; premium-off.test.ts covers it switched off.
jest.mock('../src/config/premium', () => ({ PREMIUM_ENABLED: true }));

import {
  cacheUsable, canUse, CachedEntitlements, currentSubscription, Entitlements, groupPremium, historyFloor,
  FEATURES, individualSource, receiptsLeft, SubscriptionInfo, trialDaysLeft,
} from '../src/domain/entitlements';

const NOW = Date.parse('2026-12-15T12:00:00Z');
const day = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const G = 'group-1';

function sub(over: Partial<SubscriptionInfo> = {}): SubscriptionInfo {
  return {
    product_id: 'esplit_individual:monthly', entitlement: 'individual', billing_period: 'monthly', store: 'play_store',
    status: 'active', expires_at: iso(NOW + 10 * day), grace_expires_at: null, will_renew: true, active: true,
    assigned_group_id: null, ...over,
  };
}

function ent(over: Partial<Entitlements> = {}): Entitlements {
  return {
    server_time: iso(NOW), cache_hours: 72, trial_ends_at: iso(NOW - day), individual_source: null,
    subscriptions: [], premium_groups: [],
    limits: { free_history_months: 3, free_receipts_per_month: 10, premium_receipts_per_month: 300 },
    receipts_this_month: 4, ...over,
  };
}

describe('free user', () => {
  const e = ent();
  it('has no premium features', () => {
    expect(canUse('insights_extended', e, NOW)).toBe(false);
    expect(canUse('export_personal', e, NOW)).toBe(false);
    expect(canUse('export_group', e, NOW, G)).toBe(false);
  });
  it('gets the free receipt allowance', () => expect(receiptsLeft(e, NOW, G)).toBe(6));
  it('sees history from the start of the month two months back', () => expect(historyFloor(e, NOW, G)).toBe('2026-10-01'));
  it('unknown entitlements count as free', () => {
    expect(canUse('history_unlimited', null, NOW, G)).toBe(false);
    expect(receiptsLeft(null, NOW)).toBe(0);
  });
});

describe('trial', () => {
  const e = ent({ trial_ends_at: iso(NOW + 3 * day + 1000) });
  it('unlocks everything until it ends', () => {
    expect(individualSource(e, NOW)).toBe('trial');
    expect(canUse('export_group', e, NOW, G)).toBe(true);
    expect(historyFloor(e, NOW, G)).toBeNull();
    expect(trialDaysLeft(e, NOW)).toBe(4);
  });
  it('ends on time even offline', () => {
    expect(canUse('insights_extended', e, NOW + 4 * day)).toBe(false);
    expect(trialDaysLeft(e, NOW + 4 * day)).toBe(0);
  });
});

describe('individual premium', () => {
  it('unlocks personal and group features everywhere', () => {
    const e = ent({ subscriptions: [sub()] });
    expect(individualSource(e, NOW)).toBe('subscription');
    expect(canUse('insights_extended', e, NOW)).toBe(true);
    expect(canUse('export_group', e, NOW, 'any-group')).toBe(true);
    expect(receiptsLeft(e, NOW)).toBe(296);
  });
  it('expires by date even if the cache still says active', () => {
    const e = ent({ subscriptions: [sub({ expires_at: iso(NOW - 1000) })] });
    expect(canUse('insights_extended', e, NOW)).toBe(false);
  });
  it('keeps access in the grace period', () => {
    const e = ent({ subscriptions: [sub({ status: 'grace_period', expires_at: iso(NOW - day), grace_expires_at: iso(NOW + day) })] });
    expect(canUse('insights_extended', e, NOW)).toBe(true);
    expect(canUse('insights_extended', e, NOW + 2 * day)).toBe(false);
  });
  it('cancelled keeps access until the period ends', () => {
    const e = ent({ subscriptions: [sub({ status: 'cancelled', will_renew: false })] });
    expect(canUse('export_personal', e, NOW)).toBe(true);
    expect(canUse('export_personal', e, NOW + 11 * day)).toBe(false);
  });
  it('refunded or not granted by the server never counts', () => {
    expect(canUse('export_personal', ent({ subscriptions: [sub({ status: 'refunded' })] }), NOW)).toBe(false);
    expect(canUse('export_personal', ent({ subscriptions: [sub({ active: false })] }), NOW)).toBe(false);
  });
});

describe('group premium', () => {
  const e = ent({ premium_groups: [G] });
  it('unlocks group features in that group only', () => {
    expect(canUse('export_group', e, NOW, G)).toBe(true);
    expect(canUse('history_unlimited', e, NOW, G)).toBe(true);
    expect(canUse('export_group', e, NOW, 'other')).toBe(false);
    expect(receiptsLeft(e, NOW, G)).toBe(296);
  });
  it('does not unlock personal features', () => {
    expect(canUse('insights_extended', e, NOW, G)).toBe(false);
    expect(canUse('export_personal', e, NOW)).toBe(false);
  });
  it("the buyer's expiry is re-checked by date", () => {
    const mine = ent({ premium_groups: [G], subscriptions: [sub({ entitlement: 'group', assigned_group_id: G, expires_at: iso(NOW - 1) })] });
    expect(groupPremium(mine, G, NOW)).toBe(false);
  });
});

describe('offline cache', () => {
  const cached = (over: Partial<CachedEntitlements> = {}): CachedEntitlements => ({ ...ent(), user_id: 'u1', fetched_at: iso(NOW), ...over });
  it('is used within its lifetime for the same user', () => {
    expect(cacheUsable(cached(), 'u1', NOW + 71 * 3_600_000)).toBe(true);
  });
  it('is rejected when too old, for another user, or from the future', () => {
    expect(cacheUsable(cached(), 'u1', NOW + 73 * 3_600_000)).toBe(false);
    expect(cacheUsable(cached(), 'u2', NOW)).toBe(false);
    expect(cacheUsable(cached({ fetched_at: iso(NOW + day) }), 'u1', NOW)).toBe(false);
    expect(cacheUsable(null, 'u1', NOW)).toBe(false);
  });
});

it('currentSubscription prefers a live one', () => {
  const e = ent({ subscriptions: [sub({ product_id: 'old', expires_at: iso(NOW - day), active: false }), sub({ product_id: 'new' })] });
  expect(currentSubscription(e, 'individual', NOW)?.product_id).toBe('new');
  expect(currentSubscription(e, 'group', NOW)).toBeNull();
});

describe('plan boundaries', () => {
  it('offers no premium themes: light and dark stay free', () => {
    expect(Object.keys(FEATURES)).not.toContain('premium_themes');
  });
  it('group insights: Group Premium unlocks them only in its own group', () => {
    const e = ent({ premium_groups: [G] });
    expect(canUse('insights_group', e, NOW, G)).toBe(true);
    expect(canUse('insights_group', e, NOW, 'other-group')).toBe(false);
    expect(canUse('insights_group', ent(), NOW, G)).toBe(false);
  });
  it('Group Premium never unlocks Individual Premium features', () => {
    const e = ent({ premium_groups: [G] });
    expect(canUse('insights_extended', e, NOW, G)).toBe(false);
    expect(canUse('export_personal', e, NOW, G)).toBe(false);
  });
  it('a refunded or expired subscription grants nothing', () => {
    expect(canUse('insights_extended', ent({ subscriptions: [sub({ status: 'refunded' })] }), NOW)).toBe(false);
    expect(canUse('insights_extended', ent({ subscriptions: [sub({ expires_at: iso(NOW - 1) })] }), NOW)).toBe(false);
    expect(canUse('insights_extended', ent({ subscriptions: [sub()] }), NOW)).toBe(true);
  });
});
