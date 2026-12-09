// Shared by the premium Edge Functions: secrets, PostgREST calls, the signed-in
// user, and RevenueCat's subscriber state turned into rows for
// premium_apply_subscriber(). Plain fetch, no SDKs (like notify-expense).

export const env = (name: string): string => {
  const v = Deno.env.get(name);
  if (!v) {
    throw new Error(`missing secret ${name}`);
  }
  return v;
};

/** Constant-time string comparison for shared secrets. */
export function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export class RpcError extends Error {
  constructor(public readonly code: string, public readonly status: number) {
    super(code);
  }
}

/** Calls a database function, as the service role or as the user whose JWT is given. */
export async function rpc<T>(fn: string, args: Record<string, unknown>, userJwt?: string): Promise<T> {
  const key = userJwt ? env('SUPABASE_ANON_KEY') : env('SUPABASE_SERVICE_ROLE_KEY');
  const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${userJwt ?? key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) {
    // RPC errors carry a stable code as the message (private.fail).
    let code = 'UNKNOWN';
    try {
      const m = JSON.parse(text)?.message;
      if (typeof m === 'string' && /^[A-Z_]{3,40}$/.test(m)) {
        code = m;
      }
    } catch {
      // not JSON
    }
    throw new RpcError(code, res.status);
  }
  return (text ? JSON.parse(text) : null) as T;
}

/** The signed-in user's id and JWT, or null. The JWT is checked by Supabase Auth. */
export async function currentUser(req: Request): Promise<{ id: string; jwt: string } | null> {
  const auth = req.headers.get('Authorization') ?? '';
  const jwt = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!jwt) {
    return null;
  }
  const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, {
    headers: { apikey: env('SUPABASE_ANON_KEY'), Authorization: `Bearer ${jwt}` },
  });
  if (!res.ok) {
    return null;
  }
  const user = await res.json();
  return isUuid(user?.id) ? { id: user.id, jwt } : null;
}

// ------------------------------------------------------------------ RevenueCat

/** One product as premium_apply_subscriber() expects it. */
export type SubRow = {
  product_id: string;
  store: string | null;
  is_sandbox: boolean;
  period_type: string | null;
  purchased_at: string | null;
  expires_at: string | null;
  grace_expires_at: string | null;
  unsubscribe_detected_at: string | null;
  billing_issue_detected_at: string | null;
  refunded_at: string | null;
};

type RcSubscription = {
  expires_date?: string | null;
  purchase_date?: string | null;
  period_type?: string | null;
  store?: string | null;
  is_sandbox?: boolean;
  unsubscribe_detected_at?: string | null;
  billing_issues_detected_at?: string | null;
  grace_period_expires_date?: string | null;
  refunded_at?: string | null;
  product_plan_identifier?: string | null;
};

/**
 * RevenueCat's v1 subscriber "subscriptions" object → rows. Google Play products
 * with base plans are reported as "<subscription id>:<base plan id>"; when the
 * key is only the subscription id, the plan comes from product_plan_identifier.
 */
export function toSubRows(subscriptions: Record<string, RcSubscription> | null | undefined): SubRow[] {
  return Object.entries(subscriptions ?? {}).map(([key, s]) => ({
    product_id: !key.includes(':') && s.product_plan_identifier ? `${key}:${s.product_plan_identifier}` : key,
    store: s.store ?? null,
    is_sandbox: s.is_sandbox === true,
    period_type: s.period_type ?? null,
    purchased_at: s.purchase_date ?? null,
    expires_at: s.expires_date ?? null,
    grace_expires_at: s.grace_period_expires_date ?? null,
    unsubscribe_detected_at: s.unsubscribe_detected_at ?? null,
    billing_issue_detected_at: s.billing_issues_detected_at ?? null,
    refunded_at: s.refunded_at ?? null,
  }));
}

/** Asks RevenueCat for the subscriber's current state (secret API key, server side only). */
export async function fetchSubscriber(appUserId: string): Promise<{ rows: SubRow[]; fetchedAt: string }> {
  const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(appUserId)}`, {
    headers: { Authorization: `Bearer ${env('REVENUECAT_SECRET_API_KEY')}`, Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`RevenueCat ${res.status}`);
  }
  const body = await res.json();
  const ms = Number(body?.request_date_ms);
  return {
    rows: toSubRows(body?.subscriber?.subscriptions),
    fetchedAt: new Date(Number.isFinite(ms) && ms > 0 ? ms : Date.now()).toISOString(),
  };
}

/** Fetches and stores one user's state. Returns what the database applied. */
export async function syncUser(userId: string): Promise<unknown> {
  const { rows, fetchedAt } = await fetchSubscriber(userId);
  return rpc('premium_apply_subscriber', { p_user_id: userId, p_subs: rows, p_fetched_at: fetchedAt });
}
