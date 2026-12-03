// Per-account cache of server data. Keys look like "groups", "group:<id>".
import type { SqlDb } from './sql';

export async function readCache<T>(db: SqlDb, userId: string, key: string): Promise<T | null> {
  const { rows } = await db.execute('select json from cache where user_id = ? and key = ?', [userId, key]);
  return rows[0] ? (JSON.parse(String(rows[0].json)) as T) : null;
}

export async function writeCache(db: SqlDb, userId: string, key: string, value: unknown): Promise<void> {
  await db.execute(
    `insert into cache (user_id, key, json, updated_at) values (?, ?, ?, ?)
     on conflict (user_id, key) do update set json = excluded.json, updated_at = excluded.updated_at`,
    [userId, key, JSON.stringify(value), Date.now()],
  );
}

/** Drops everything cached for an account (on sign-out). Pending outbox items are kept. */
export async function clearCache(db: SqlDb, userId: string): Promise<void> {
  await db.execute('delete from cache where user_id = ?', [userId]);
}
