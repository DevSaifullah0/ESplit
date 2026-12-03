import React from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useSync } from '../state/sync';
import { Banner } from './components';

/** Never hides sync state: offline, waiting and failed items are always surfaced. */
export function SyncBanner({ groupId }: { groupId?: string }) {
  const { online, items } = useSync();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const scoped = groupId ? items.filter(i => i.group_id === groupId) : items;
  const failed = scoped.filter(i => i.status === 'failed').length;
  const pending = scoped.length - failed;
  const open = () => nav.navigate('SyncQueue');

  if (failed > 0) {
    return (
      <Banner
        icon="alert"
        tone="error"
        text={`${failed} ${failed === 1 ? 'entry' : 'entries'} couldn't be saved. Nothing was lost.`}
        action="Review"
        onAction={open}
      />
    );
  }
  if (!online) {
    return (
      <Banner
        icon="offline"
        text={pending > 0 ? `You're offline. ${pending} waiting to sync.` : "You're offline. Showing saved data."}
        action={pending > 0 ? 'View' : undefined}
        onAction={open}
      />
    );
  }
  if (pending > 0) {
    return <Banner icon="retry" text={`Syncing ${pending} ${pending === 1 ? 'entry' : 'entries'}…`} action="View" onAction={open} />;
  }
  return null;
}
