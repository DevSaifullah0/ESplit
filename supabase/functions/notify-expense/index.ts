// notify-expense: called through pg_net by the expenses_notify_added trigger
// with { expense_id }, telling every other active member of the group, and by
// settlements_notify_added with { settlement_id }, telling the people in the
// payment other than whoever recorded it. Everyone's mute and on/off choices
// are applied by the *_push_targets functions. Sent through FCM.
//
// Secrets (supabase secrets set ...):
//   PUSH_WEBHOOK_SECRET       same value as the vault secret push_webhook_secret
//   FIREBASE_SERVICE_ACCOUNT  the Firebase service-account JSON, as one string
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// Deploy with --no-verify-jwt: the caller is the database, authenticated by
// the shared secret header instead of a user JWT.

import { buildMessage, buildSettlementMessage, type PushTargets, type SettlementTargets } from './message.ts';

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

const env = (name: string) => {
  const v = Deno.env.get(name);
  if (!v) {
    throw new Error(`missing secret ${name}`);
  }
  return v;
};

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!res.ok) {
    throw new Error(`${fn} failed: ${res.status}`);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

const b64url = (bytes: Uint8Array | string) =>
  btoa(typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

// An OAuth access token for FCM, from the service account (RS256 JWT grant).
let cached: { token: string; expires: number } | null = null;
async function accessToken(sa: ServiceAccount): Promise<string> {
  if (cached && cached.expires > Date.now() + 60_000) {
    return cached.token;
  }
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  );
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), ch => ch.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claims}`)));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${b64url(sig)}`,
    }),
  });
  if (!res.ok) {
    throw new Error(`Google token exchange failed: ${res.status}`);
  }
  const body = await res.json();
  cached = { token: body.access_token, expires: Date.now() + body.expires_in * 1000 };
  return cached.token;
}

/** Sends one message: 'ok', 'dead' when FCM says the token is gone, or the failure. */
async function send(sa: ServiceAccount, token: string, message: unknown): Promise<string> {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(sa)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  });
  if (res.ok) {
    return 'ok';
  }
  const err = await res.json().catch(() => ({}));
  const code = err?.error?.details?.find((d: { errorCode?: string }) => d.errorCode)?.errorCode;
  // Only drop tokens FCM says are gone; INVALID_ARGUMENT can mean our own message is wrong.
  if (res.status === 404 || code === 'UNREGISTERED') {
    return 'dead';
  }
  console.warn('FCM send failed', res.status, code ?? '', token.slice(0, 8));
  return `${res.status} ${code ?? err?.error?.status ?? ''}`.trim();
}

Deno.serve(async req => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }
  if (!sameSecret(req.headers.get('x-push-secret') ?? '', env('PUSH_WEBHOOK_SECRET'))) {
    return new Response('Forbidden', { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  let sends: { token: string; message: unknown }[];
  if (typeof body.expense_id === 'string') {
    const t = await rpc<PushTargets | null>('expense_push_targets', { p_expense_id: body.expense_id });
    sends = t ? t.tokens.map(token => ({ token, message: buildMessage(t, token) })) : [];
  } else if (typeof body.settlement_id === 'string') {
    const t = await rpc<SettlementTargets | null>('settlement_push_targets', { p_settlement_id: body.settlement_id });
    sends = t ? t.targets.map(x => ({ token: x.token, message: buildSettlementMessage(t, x.token, x.side) })) : [];
  } else {
    return new Response('expense_id or settlement_id required', { status: 400 });
  }
  if (sends.length === 0) {
    return Response.json({ sent: 0 });
  }

  const sa = JSON.parse(env('FIREBASE_SERVICE_ACCOUNT')) as ServiceAccount;
  const dead: string[] = [];
  const errors: string[] = [];
  let sent = 0;
  // Small batches keep well inside FCM's per-project rate limits.
  for (let i = 0; i < sends.length; i += 50) {
    const batch = sends.slice(i, i + 50);
    const results = await Promise.all(
      batch.map(x => send(sa, x.token, x.message).catch(e => (e instanceof Error ? e.message : 'error'))),
    );
    results.forEach((r, j) => {
      if (r === 'ok') {
        sent++;
      } else if (r === 'dead') {
        dead.push(batch[j].token);
      } else {
        errors.push(r);
      }
    });
  }
  if (dead.length) {
    await rpc('forget_push_tokens', { p_tokens: dead });
  }
  return Response.json({ sent, dropped: dead.length, failed: errors.length, errors });
});
