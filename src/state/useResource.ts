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

export function useResource<T>(key: string, fetcher: () => Promise<T>): Resource<T> {
  const { userId } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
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

  useEffect(() => onInvalidate(prefix => key.startsWith(prefix) && refresh()), [key, refresh]);

  return { data, error, loading, refreshing, refresh };
}
