// export-report: builds a CSV or PDF report and returns a short-lived download link.
//
//   POST { group_id?: uuid, format: 'csv' | 'pdf', from?: 'YYYY-MM-DD', to?: 'YYYY-MM-DD', title?: string }
//   → { url, filename, expires_in }
//
// The data comes from get_export_data() called with the user's own JWT, so the
// database checks membership and the user's plan (PREMIUM_REQUIRED otherwise).
// The file is stored in the private "exports" bucket under the user's id and
// shared through a signed link that expires after 10 minutes. Only the newest
// report per user is kept; older ones are deleted when a new one is made.
//
// Secrets: none beyond what Supabase provides (SUPABASE_URL, SUPABASE_ANON_KEY,
// SUPABASE_SERVICE_ROLE_KEY). Deployed with JWT verification on (the default).
// The fonts directory must be bundled: see [functions.export-report] in config.toml.

import { currentUser, env, isUuid, json, rpc, RpcError } from '../_shared/premium.ts';
import { ExportData, toCsv, toPdf } from './report.ts';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const LINK_SECONDS = 600;

let fonts: { regular: Uint8Array; bold: Uint8Array } | null = null;
async function loadFonts() {
  fonts ??= {
    regular: await Deno.readFile(new URL('./fonts/Inter-Regular.ttf', import.meta.url)),
    bold: await Deno.readFile(new URL('./fonts/Inter-Bold.ttf', import.meta.url)),
  };
  return fonts;
}

async function storage(path: string, init: RequestInit) {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  return fetch(`${env('SUPABASE_URL')}/storage/v1/${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, ...(init.headers ?? {}) },
  });
}

Deno.serve(async req => {
  if (req.method !== 'POST') {
    return json({ error: 'method not allowed' }, 405);
  }
  const user = await currentUser(req);
  if (!user) {
    return json({ error: 'NOT_AUTHENTICATED' }, 401);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'INVALID_INPUT' }, 400);
  }
  const groupId = body.group_id ?? null;
  const format = body.format;
  const from = body.from ?? null;
  const to = body.to ?? null;
  if ((groupId !== null && !isUuid(groupId)) || (format !== 'csv' && format !== 'pdf') ||
      (from !== null && (typeof from !== 'string' || !DATE.test(from))) ||
      (to !== null && (typeof to !== 'string' || !DATE.test(to)))) {
    return json({ error: 'INVALID_INPUT' }, 400);
  }

  let data: ExportData;
  try {
    data = await rpc<ExportData>('get_export_data', { p_group_id: groupId, p_from: from, p_to: to }, user.jwt);
  } catch (e) {
    if (e instanceof RpcError) {
      return json({ error: e.code }, e.code === 'PREMIUM_REQUIRED' ? 402 : e.status >= 500 ? 502 : 403);
    }
    return json({ error: 'SERVER_UNAVAILABLE' }, 502);
  }

  const base = data.kind === 'group' ? data.group.name : 'ESplit';
  const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 80)
    : data.kind === 'group' ? `${data.group.name} report` : 'My expenses';
  const range = from || to ? `${from ?? '…'} – ${to ?? '…'}` : 'All dates';
  const subtitle = `${range} · Generated ${new Date().toISOString().slice(0, 10)}`;

  const bytes = format === 'csv'
    // BOM so spreadsheet apps open non-Latin text correctly.
    ? new TextEncoder().encode('\uFEFF' + toCsv(data))
    : await toPdf(data, title, subtitle, await loadFonts());
  const contentType = format === 'csv' ? 'text/csv' : 'application/pdf';
  const slug = base.normalize('NFKD').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'ESplit';
  const filename = `${slug}-${new Date().toISOString().slice(0, 10)}.${format}`;
  const path = `${user.id}/${crypto.randomUUID()}.${format}`;

  // Keep only the newest report per person: earlier ones are deleted first.
  const listed = await storage('object/list/exports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefix: user.id, limit: 100 }),
  }).catch(() => null);
  const old = listed?.ok ? ((await listed.json()) as { name?: string }[]).map(o => o.name).filter((n): n is string => !!n) : [];
  if (old.length) {
    await storage('object/exports', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: old.map(n => `${user.id}/${n}`) }),
    }).catch(() => null);
  }

  const up = await storage(`object/exports/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': contentType, 'x-upsert': 'false' },
    body: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: contentType }),
  });
  if (!up.ok) {
    return json({ error: 'SERVER_UNAVAILABLE' }, 502);
  }
  const signed = await storage(`object/sign/exports/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: LINK_SECONDS }),
  });
  const signedUrl = signed.ok ? (await signed.json())?.signedURL : null;
  if (typeof signedUrl !== 'string') {
    return json({ error: 'SERVER_UNAVAILABLE' }, 502);
  }
  const url = `${env('SUPABASE_URL')}/storage/v1${signedUrl}&download=${encodeURIComponent(filename)}`;
  return json({ url, filename, expires_in: LINK_SECONDS });
});
