import { GENERATED_ENV } from './env.generated';

export type Env = { supabaseUrl: string; supabaseAnonKey: string; appEnv: string };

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
