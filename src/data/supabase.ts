import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { Env } from '../config/env';
import { getLocalDb } from './localDb';

// Auth session persisted in SQLite (kv table) so it survives restarts.
const sessionStorage = {
  async getItem(key: string) {
    const db = await getLocalDb();
    const { rows } = await db.execute('select value from kv where key = ?', [key]);
    return rows[0] ? String(rows[0].value) : null;
  },
  async setItem(key: string, value: string) {
    const db = await getLocalDb();
    await db.execute(
      'insert into kv (key, value) values (?, ?) on conflict (key) do update set value = excluded.value',
      [key, value],
    );
  },
  async removeItem(key: string) {
    const db = await getLocalDb();
    await db.execute('delete from kv where key = ?', [key]);
  },
};

/** Requests that take longer than this fail as NETWORK instead of spinning forever. */
export const REQUEST_TIMEOUT_MS = 20_000;

/**
 * fetch with a timeout. A timed-out write has an unknown outcome, so retrying
 * must be safe: money-changing RPCs carry idempotency keys, and the other
 * writes (profile, group details, roles, membership) are naturally idempotent.
 */
export function fetchWithTimeout(input: RequestInfo, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const outer = init?.signal;
  if (outer) {
    if (outer.aborted) {
      controller.abort();
    } else {
      outer.addEventListener('abort', () => controller.abort());
    }
  }
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);
  return fetch(input, { ...init, signal: controller.signal as RequestInit['signal'] })
    .catch((e: unknown) => {
      // Surface as a network failure (TypeError) so it maps to NETWORK and is retried.
      throw timedOut ? new TypeError('Network request timed out') : e;
    })
    .finally(() => clearTimeout(timer));
}

let client: SupabaseClient | null = null;

export function initSupabase(env: Env): SupabaseClient {
  if (!client) {
    client = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      global: { fetch: fetchWithTimeout as unknown as typeof fetch },
      auth: {
        storage: sessionStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
    // Refresh tokens only while the app is in the foreground.
    AppState.addEventListener('change', state => {
      if (state === 'active') {
        client?.auth.startAutoRefresh();
      } else {
        client?.auth.stopAutoRefresh();
      }
    });
  }
  return client;
}

export function supabase(): SupabaseClient {
  if (!client) {
    throw new Error('Supabase not initialised');
  }
  return client;
}
