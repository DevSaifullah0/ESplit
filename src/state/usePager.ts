// Pagination on top of a cached first page. The first page comes from
// useResource (so it shows offline and refreshes with realtime); older pages
// are fetched on demand and appended, de-duplicated by id.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { AppError, toAppError } from '../domain/errors';

export type Pager<T> = {
  items: T[];
  more: boolean;
  loadingMore: boolean;
  error: AppError | null;
  loadMore: () => void;
  /** Pass to a ScrollView's onScroll: loads the next page near the bottom. */
  onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
};

export function usePager<T extends { id: string }>(
  first: T[] | null,
  firstMore: boolean,
  fetchNext: (loaded: T[]) => Promise<{ items: T[]; more: boolean }>,
  resetKey: string,
): Pager<T> {
  const [extra, setExtra] = useState<T[]>([]);
  const [extraMore, setExtraMore] = useState<boolean | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    setExtra([]);
    setExtraMore(null);
    setError(null);
  }, [resetKey]);

  const items = useMemo(() => {
    const seen = new Set<string>();
    return [...(first ?? []), ...extra].filter(x => (seen.has(x.id) ? false : (seen.add(x.id), true)));
  }, [first, extra]);
  const more = extraMore ?? firstMore;

  const fetchRef = useRef(fetchNext);
  fetchRef.current = fetchNext;
  const loadMore = useCallback(() => {
    if (inFlight.current || !more || !first) {
      return;
    }
    inFlight.current = true;
    setLoadingMore(true);
    setError(null);
    fetchRef
      .current(items)
      .then(page => {
        setExtra(prev => [...prev, ...page.items]);
        setExtraMore(page.more);
      })
      .catch(e => setError(toAppError(e)))
      .finally(() => {
        inFlight.current = false;
        setLoadingMore(false);
      });
  }, [more, first, items]);

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
      // Within about a screen of the end, and not after a failed page (that waits for a tap).
      if (!error && contentOffset.y + layoutMeasurement.height >= contentSize.height - layoutMeasurement.height) {
        loadMore();
      }
    },
    [error, loadMore],
  );

  return { items, more, loadingMore, error, loadMore, onScroll };
}
