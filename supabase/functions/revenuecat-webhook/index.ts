// revenuecat-webhook: RevenueCat calls this for every subscription event
// (purchase, renewal, cancellation, billing issue, expiration, refund, transfer…).
//
// The event body is only a hint. For each affected user we ask RevenueCat for the
// subscriber's current state and store that, so deliveries can arrive twice or out
// of order without harm. Each event id is logged; an event already processed is
// skipped, and one that failed is processed again when RevenueCat retries.
//
// Secrets (supabase secrets set ...):
//   REVENUECAT_WEBHOOK_AUTH    the exact Authorization header value set in
//                              RevenueCat → Integrations → Webhooks
//   REVENUECAT_SECRET_API_KEY  RevenueCat secret API key (v1, starts with sk_)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// Deploy with --no-verify-jwt: RevenueCat authenticates with the header above.

import { env, isUuid, json, rpc, sameSecret, syncUser } from '../_shared/premium.ts';

Deno.serve(async req => {
  if (req.method !== 'POST') {
    return json({ error: 'method not allowed' }, 405);
  }
  if (!sameSecret(req.headers.get('Authorization') ?? '', env('REVENUECAT_WEBHOOK_AUTH'))) {
    return json({ error: 'unauthorized' }, 401);
  }

  let event: Record<string, unknown>;
  try {
    event = (await req.json())?.event;
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const id = event?.id;
  const type = typeof event?.type === 'string' ? event.type : 'UNKNOWN';
  if (typeof id !== 'string' || !id) {
    return json({ error: 'missing event id' }, 400);
  }

  const appUserId = typeof event.app_user_id === 'string' ? event.app_user_id : null;
  const fresh = await rpc<boolean>('premium_record_webhook', { p_event_id: id, p_type: type, p_app_user_id: appUserId });
  if (!fresh) {
    return json({ ok: true, duplicate: true });
  }

  // Everyone the event touches. Transfers move a purchase between accounts, so
  // both sides are refreshed. Anonymous RevenueCat ids ($RCAnonymousID…) are not
  // ESplit accounts and are skipped: the app always logs in with the Supabase user id.
  const ids = new Set<string>();
  for (const v of [appUserId, event.original_app_user_id,
                   ...(Array.isArray(event.transferred_from) ? event.transferred_from : []),
                   ...(Array.isArray(event.transferred_to) ? event.transferred_to : [])]) {
    if (isUuid(v)) {
      ids.add(v.toLowerCase());
    }
  }

  try {
    if (type !== 'TEST') {
      for (const userId of ids) {
        await syncUser(userId);
      }
    }
    await rpc('premium_finish_webhook', { p_event_id: id, p_error: null });
    return json({ ok: true, users: ids.size });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await rpc('premium_finish_webhook', { p_event_id: id, p_error: message }).catch(() => {});
    // A 5xx makes RevenueCat retry later.
    return json({ error: 'processing failed' }, 500);
  }
});
