// Server calls for ESplit Premium. The app never reports purchases itself:
// after a purchase or restore it asks the sync-subscription function to fetch
// the verified state from RevenueCat, then re-reads its entitlements.
import { AppError, ERROR_MESSAGES, ErrorCode, toAppError } from '../domain/errors';
import type { Entitlements } from '../domain/entitlements';
import { supabase } from './supabase';

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let res: { data: unknown; error: unknown };
  try {
    res = await supabase().rpc(fn, args);
  } catch (e) {
    throw toAppError(e);
  }
  if (res.error) {
    throw toAppError(res.error);
  }
  return res.data as T;
}

/** Calls an Edge Function; its `{ error: CODE }` replies become AppErrors. */
async function invoke<T>(name: string, body: Record<string, unknown>): Promise<T> {
  let res: { data: unknown; error: unknown };
  try {
    res = await supabase().functions.invoke(name, { body });
  } catch (e) {
    throw toAppError(e);
  }
  if (res.error) {
    const ctx = (res.error as { context?: { json?: () => Promise<unknown> } }).context;
    let code: unknown;
    try {
      code = ((await ctx?.json?.()) as { error?: unknown } | undefined)?.error;
    } catch {
      // not JSON
    }
    if (typeof code === 'string' && code in ERROR_MESSAGES) {
      throw new AppError(code as ErrorCode);
    }
    throw toAppError(res.error);
  }
  return res.data as T;
}

export const fetchEntitlements = () => rpc<Entitlements>('get_my_entitlements');

export type GroupPremium = {
  active: boolean;
  purchased_by: string | null;
  purchased_by_me: boolean;
  expires_at: string | null;
  will_renew: boolean;
  status: string | null;
};
export const fetchGroupPremium = (groupId: string) => rpc<GroupPremium>('get_group_premium', { p_group_id: groupId });
export const assignGroupPremium = (groupId: string) => rpc<GroupPremium>('assign_group_premium', { p_group_id: groupId });
export const unassignGroupPremium = (groupId: string) => rpc<void>('unassign_group_premium', { p_group_id: groupId });

/** Has the server fetch the signed-in user's verified subscription state from RevenueCat. */
export const syncSubscription = () => invoke<{ ok: boolean }>('sync-subscription', {});

export type ExportRequest = { groupId?: string; format: 'csv' | 'pdf'; from?: string; to?: string; title?: string };
/** Builds a report on the server (plan checked there); returns a link valid for 10 minutes. */
export const createExport = (r: ExportRequest) =>
  invoke<{ url: string; filename: string; expires_in: number }>('export-report', {
    group_id: r.groupId ?? null, format: r.format, from: r.from ?? null, to: r.to ?? null, title: r.title ?? null,
  });

export const trackEvent = (name: string, props: Record<string, string | number | boolean>, platform: 'ios' | 'android') =>
  rpc<void>('track_event', { p_name: name, p_props: props, p_platform: platform, p_app_version: null });
