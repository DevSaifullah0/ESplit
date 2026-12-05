import React from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useSync } from '../state/sync';
import { Banner } from './components';
import { t, tn } from '../i18n';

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
        text={tn(failed, "{count} entry couldn't be saved. Nothing was lost.", "{count} entries couldn't be saved. Nothing was lost.")}
        action={t('Review')}
        onAction={open}
      />
    );
  }
  if (!online) {
    return (
      <Banner
        icon="offline"
        text={pending > 0 ? t("You're offline. {count} waiting to sync.", { count: pending }) : t("You're offline. Showing saved data.")}
        action={pending > 0 ? t('View') : undefined}
        onAction={open}
      />
    );
  }
  if (pending > 0) {
    return <Banner icon="retry" text={tn(pending, 'Syncing {count} entry…', 'Syncing {count} entries…')} action={t('View')} onAction={open} />;
  }
  return null;
}
