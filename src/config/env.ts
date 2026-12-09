import { GENERATED_ENV } from './env.generated';

export type Env = { supabaseUrl: string; supabaseAnonKey: string; appEnv: string };

/** Google sign-in client IDs; empty strings when not configured (the button is hidden). */
export function googleClientIds(): { web: string; ios: string } {
  const g = GENERATED_ENV as { GOOGLE_WEB_CLIENT_ID?: string; GOOGLE_IOS_CLIENT_ID?: string };
  return { web: (g.GOOGLE_WEB_CLIENT_ID ?? '').trim(), ios: (g.GOOGLE_IOS_CLIENT_ID ?? '').trim() };
}

/**
 * RevenueCat public SDK keys (per platform); empty when not configured, and
 * purchases are then shown as unavailable. Public keys only: the secret key
 * lives in Supabase Edge Function secrets.
 */
export function revenueCatKeys(): { android: string; ios: string } {
  const g = GENERATED_ENV as { REVENUECAT_ANDROID_API_KEY?: string; REVENUECAT_IOS_API_KEY?: string };
  return { android: (g.REVENUECAT_ANDROID_API_KEY ?? '').trim(), ios: (g.REVENUECAT_IOS_API_KEY ?? '').trim() };
}

/** Validates configuration; returns a list of problems instead of crashing. */
export function readEnv(): { env: Env | null; problems: string[] } {
  const problems: string[] = [];
  const url = GENERATED_ENV.SUPABASE_URL.trim();
  const key = GENERATED_ENV.SUPABASE_ANON_KEY.trim();
  if (!/^https?:\/\/\S+$/.test(url)) {
    problems.push('SUPABASE_URL is missing or not a URL.');
  }
  if (!key) {
    problems.push('SUPABASE_ANON_KEY is missing.');
  }
  return problems.length
    ? { env: null, problems }
    : { env: { supabaseUrl: url, supabaseAnonKey: key, appEnv: GENERATED_ENV.APP_ENV || 'development' }, problems };
}
