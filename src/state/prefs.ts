// Device-level flags (not per account), stored in the local kv table and
// mirrored in memory so navigation can read them synchronously.
import { getLocalDb } from '../data/localDb';

const ONBOARDED = 'onboarding_done';
let onboarded = false;

/** Loads the flag once at startup. */
export async function loadOnboarded(): Promise<boolean> {
  const db = await getLocalDb();
  const { rows } = await db.execute('select value from kv where key = ?', [ONBOARDED]);
  onboarded = rows.length > 0;
  return onboarded;
}

export const isOnboarded = () => onboarded;

export async function markOnboarded(): Promise<void> {
  onboarded = true;
  const db = await getLocalDb();
  await db.execute('insert or replace into kv (key, value) values (?, ?)', [ONBOARDED, '1']);
}
