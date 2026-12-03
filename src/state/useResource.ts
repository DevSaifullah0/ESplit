// Cache-first server resource: shows the last cached copy instantly, then
// refreshes from Supabase and stores the result for offline use.
import { useCallback, useEffect, useRef, useState } from 'react';
import { readCache, writeCache } from '../data/cache';
import { getLocalDb } from '../data/localDb';
import { AppError, toAppError } from '../domain/errors';
import { useAuth } from './auth';
import { onInvalidate } from './invalidate';

export type Resource<T> = {
  data: T | null;
  error: AppError | null;
  loading: boolean;
  refreshing: boolean;
  refresh: () => Promise<void>;
};

/** Every screen shows its loading skeleton for at least this long when it opens. */
export const MIN_SKELETON_MS = 1000;

export function useResource<T>(key: string, fetcher: () => Promise<T>): Resource<T> {
  const { userId } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [held, setHeld] = useState(true);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const refresh = useCallback(async () => {
    if (!userId) {
      return;
    }
    setRefreshing(true);
    try {
      const fresh = await fetcherRef.current();
      setData(fresh);
      setError(null);
      await writeCache(await getLocalDb(), userId, key, fresh);
    } catch (e) {
      setError(toAppError(e));
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [key, userId]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setData(null);
    (async () => {
      if (userId) {
        const cached = await readCache<T>(await getLocalDb(), userId, key);
        if (alive && cached) {
          setData(cached);
          setLoading(false);
        }
      }
      if (alive) {
        refresh();
      }
    })();
    return () => {
      alive = false;
    };
  }, [key, userId, refresh]);

  // Data keeps loading underneath; only showing it waits. Refreshes and
  // realtime updates later on never bring the skeleton back.
  useEffect(() => {
    setHeld(true);
    const t = setTimeout(() => setHeld(false), MIN_SKELETON_MS);
    return () => clearTimeout(t);
  }, [key, userId]);

  useEffect(() => onInvalidate(prefix => key.startsWith(prefix) && refresh()), [key, refresh]);

  return held ? { data: null, error: null, loading: true, refreshing, refresh } : { data, error, loading, refreshing, refresh };
}
