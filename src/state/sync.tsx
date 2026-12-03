// Owns the outbox: drains it on launch, foreground, reconnect and after each
// enqueue, schedules backoff wake-ups, and exposes queue state to the UI.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { sendCommand } from '../data/api';
import { getLocalDb } from '../data/localDb';
import { Outbox, OutboxCommand, OutboxItem } from '../sync/outbox';
import { useAuth } from './auth';
import { uuid } from './ids';
import { invalidate } from './invalidate';

type SyncState = {
  online: boolean;
  items: OutboxItem[];
  enqueue: (cmd: OutboxCommand) => Promise<OutboxItem>;
  retry: (id: string) => Promise<void>;
  discard: (id: string) => Promise<void>;
  syncNow: () => void;
};

const Ctx = createContext<SyncState | null>(null);

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { userId } = useAuth();
  const [outbox, setOutbox] = useState<Outbox | null>(null);
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [online, setOnline] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    getLocalDb().then(db => {
      if (alive) {
        setOutbox(
          new Outbox({
            db,
            send: sendCommand,
            newId: uuid,
            onSynced: item => {
              invalidate(`group:${item.group_id}`);
              invalidate('groups');
              invalidate('activity');
            },
          }),
        );
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (outbox && userId) {
      setItems(await outbox.list(userId));
    } else {
      setItems([]);
    }
  }, [outbox, userId]);

  const syncNow = useCallback(() => {
    if (!outbox || !userId) {
      return;
    }
    outbox.drain(userId).then(async () => {
      if (timer.current) {
        clearTimeout(timer.current);
      }
      const next = await outbox.nextWakeAt(userId);
      if (next != null) {
        timer.current = setTimeout(syncNow, Math.max(500, next - Date.now()));
      }
    });
  }, [outbox, userId]);

  useEffect(() => {
    if (!outbox) {
      return;
    }
    reload();
    const unsub = outbox.subscribe(reload);
    syncNow(); // resume queue on launch / account switch
    return () => {
      unsub();
    };
  }, [outbox, reload, syncNow]);

  useEffect(() => {
    const unsubNet = NetInfo.addEventListener(s => {
      const isOnline = s.isConnected !== false && s.isInternetReachable !== false;
      setOnline(prev => {
        if (!prev && isOnline) {
          syncNow();
          invalidate(''); // reconcile everything from the server
        }
        return isOnline;
      });
    });
    const appSub = AppState.addEventListener('change', s => {
      if (s === 'active') {
        syncNow();
        invalidate('');
      }
    });
    return () => {
      unsubNet();
      appSub.remove();
      if (timer.current) {
        clearTimeout(timer.current);
      }
    };
  }, [syncNow]);

  const value = useMemo<SyncState>(
    () => ({
      online,
      items,
      async enqueue(cmd) {
        if (!outbox || !userId) {
          throw new Error('Not ready');
        }
        const item = await outbox.enqueue(userId, cmd);
        syncNow();
        return item;
      },
      async retry(id) {
        await outbox?.retry(id);
        syncNow();
      },
      async discard(id) {
        await outbox?.discard(id);
      },
      syncNow,
    }),
    [online, items, outbox, userId, syncNow],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSync(): SyncState {
  const v = useContext(Ctx);
  if (!v) {
    throw new Error('useSync outside SyncProvider');
  }
  return v;
}
