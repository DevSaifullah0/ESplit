import { assertEquals } from 'jsr:@std/assert@1';
import { isUuid, sameSecret, toSubRows } from './premium.ts';

Deno.test('sameSecret compares exactly', () => {
  assertEquals(sameSecret('Bearer abc', 'Bearer abc'), true);
  assertEquals(sameSecret('Bearer abc', 'Bearer abd'), false);
  assertEquals(sameSecret('', 'x'), false);
});

Deno.test('isUuid accepts only Supabase user ids', () => {
  assertEquals(isUuid('e2e2e2e2-0000-0000-0000-000000000002'), true);
  assertEquals(isUuid('$RCAnonymousID:abc'), false);
  assertEquals(isUuid(null), false);
});

Deno.test('toSubRows maps RevenueCat subscriptions', () => {
  const rows = toSubRows({
    'esplit_individual:monthly': {
      expires_date: '2027-01-01T00:00:00Z', purchase_date: '2026-12-01T00:00:00Z', period_type: 'normal',
      store: 'play_store', is_sandbox: true, unsubscribe_detected_at: '2026-12-05T00:00:00Z',
      billing_issues_detected_at: null, grace_period_expires_date: null, refunded_at: null,
    },
    esplit_group: { expires_date: '2027-01-01T00:00:00Z', store: 'play_store', product_plan_identifier: 'monthly' },
    esplit_individual_yearly: { expires_date: null, store: 'app_store' },
  });
  assertEquals(rows.map(r => r.product_id), ['esplit_individual:monthly', 'esplit_group:monthly', 'esplit_individual_yearly']);
  assertEquals(rows[0].is_sandbox, true);
  assertEquals(rows[0].unsubscribe_detected_at, '2026-12-05T00:00:00Z');
  assertEquals(rows[1].is_sandbox, false);
  assertEquals(rows[2].expires_at, null);
  assertEquals(toSubRows(undefined), []);
});
