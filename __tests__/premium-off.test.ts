import { canUse, FEATURES, historyFloor, receiptsLeft, Entitlements, Feature } from '../src/domain/entitlements';

// src/config/premium.ts ships with PREMIUM_ENABLED = false.
const NOW = Date.parse('2026-12-15T12:00:00Z');
const free: Entitlements = {
  server_time: new Date(NOW).toISOString(), cache_hours: 72, trial_ends_at: null, individual_source: null,
  subscriptions: [], premium_groups: [],
  limits: { free_history_months: 3, free_receipts_per_month: 10, premium_receipts_per_month: 300 },
  receipts_this_month: 12,
};

describe('Premium switched off', () => {
  it('unlocks every feature for a free account, even without entitlements', () => {
    for (const f of Object.keys(FEATURES) as Feature[]) {
      expect(canUse(f, free, NOW, 'g1')).toBe(true);
      expect(canUse(f, null, NOW)).toBe(true);
    }
  });

  it('shows full history and the larger receipt allowance', () => {
    expect(historyFloor(free, NOW, 'g1')).toBeNull();
    expect(historyFloor(null, NOW)).toBeNull();
    expect(receiptsLeft(free, NOW, 'g1')).toBe(288);
  });
});
