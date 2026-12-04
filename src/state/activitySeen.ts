// When this account last opened Notifications on this phone, so Home's bell can
// count what's new since. Kept in the local kv table per account and mirrored
// in memory so the badge clears the moment Notifications opens.
import { useEffect, useState } from 'react';
import { getLocalDb } from '../data/localDb';
import type { ActivityEvent } from '../data/api';

const keyOf = (userId: string) => `activity_seen:${userId}`;
// undefined: not loaded yet; null: never opened Notifications on this phone.
const seen = new Map<string, string | null>();
const listeners = new Set<() => void>();

async function load(userId: string): Promise<void> {
  if (seen.has(userId)) {
    return;
  }
  const db = await getLocalDb();
  const { rows } = await db.execute('select value from kv where key = ?', [keyOf(userId)]);
  const v = rows[0]?.value;
  seen.set(userId, typeof v === 'string' ? v : null);
  listeners.forEach(l => l());
}

/** When Notifications was last opened (null: never), loading it if needed. */
export async function activitySeenAt(userId: string): Promise<string | null> {
  await load(userId);
  return seen.get(userId) ?? null;
}

/** Remembers that everything up to `at` (a server timestamp) has been seen. */
export function markActivitySeen(userId: string, at: string): void {
  const prev = seen.get(userId);
  if (prev && Date.parse(prev) >= Date.parse(at)) {
    return;
  }
  seen.set(userId, at);
  listeners.forEach(l => l());
  getLocalDb()
    .then(db => db.execute('insert or replace into kv (key, value) values (?, ?)', [keyOf(userId), at]))
    .catch(() => {});
}

/**
 * How many of these events other people made since Notifications was last opened.
 * The first time, nothing counts as new: the badge starts from today rather
 * than from the whole history.
 */
export function useUnreadActivity(userId: string | null, events: ActivityEvent[] | undefined): number {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump(n => n + 1);
    listeners.add(l);
    if (userId) {
      load(userId).catch(() => {});
    }
    return () => {
      listeners.delete(l);
    };
  }, [userId]);

  const at = userId ? seen.get(userId) : undefined;
  useEffect(() => {
    if (userId && at === null && events?.length) {
      markActivitySeen(userId, events[0].created_at);
    }
  }, [userId, at, events]);

  if (!userId || !at || !events) {
    return 0;
  }
  const since = Date.parse(at);
  return events.filter(e => e.actor_user_id !== userId && Date.parse(e.created_at) > since).length;
}
