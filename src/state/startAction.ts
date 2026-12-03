// Opens "add expense" / "settle up" in one step. With a single active group
// it goes straight to that group's form; otherwise it asks which group.
// Going through the group picker first would present one sheet and then swap
// it for another, which reads as the sheet closing and reopening.
import { useCallback, useRef } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { GroupSummary } from '../data/api';
import { readCache } from '../data/cache';
import { getLocalDb } from '../data/localDb';
import type { RootStackParamList } from '../navigation/types';
import { useAuth } from './auth';

export function useStartAction(): (action: 'expense' | 'settle') => void {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { userId } = useAuth();
  const busy = useRef(false);
  return useCallback(
    (action: 'expense' | 'settle') => {
      // One sheet per tap, even if the tab bar reports the press twice.
      if (busy.current) {
        return;
      }
      busy.current = true;
      setTimeout(() => (busy.current = false), 700);
      (async () => {
        let only: string | null = null;
        if (userId) {
          const groups = await getLocalDb()
            .then(db => readCache<GroupSummary[]>(db, userId, 'groups'))
            .catch(() => null);
          const active = (groups ?? []).filter(g => !g.archived_at);
          only = active.length === 1 ? active[0].id : null;
        }
        if (only && action === 'expense') {
          nav.navigate('ExpenseForm', { groupId: only });
        } else if (only) {
          nav.navigate('SettleUp', { groupId: only });
        } else {
          nav.navigate('PickGroup', { action });
        }
      })();
    },
    [nav, userId],
  );
}
