// sync-subscription: the app calls this right after a purchase or a restore so
// the new state is on the server at once, without waiting for the webhook.
// The app sends no purchase details: the server asks RevenueCat about the
// signed-in user (from their JWT) and stores what RevenueCat says.
//
// Secrets: REVENUECAT_SECRET_API_KEY. SUPABASE_URL, SUPABASE_ANON_KEY and
// SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. Deployed with JWT
// verification on (the default).

import { currentUser, json, syncUser } from '../_shared/premium.ts';

Deno.serve(async req => {
  if (req.method !== 'POST') {
    return json({ error: 'method not allowed' }, 405);
  }
  const user = await currentUser(req);
  if (!user) {
    return json({ error: 'NOT_AUTHENTICATED' }, 401);
  }
  try {
    const result = await syncUser(user.id);
    return json({ ok: true, result });
  } catch {
    return json({ error: 'SERVER_UNAVAILABLE' }, 502);
  }
});
