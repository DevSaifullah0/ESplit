import React, { useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ActivityEvent, fetchActivity } from '../data/api';
import type { RootStackParamList } from '../navigation/types';
import { activitySeenAt, markActivitySeen } from '../state/activitySeen';
import { useAuth } from '../state/auth';
import { usePager } from '../state/usePager';
import { useResource } from '../state/useResource';
import { Avatar, Banner, EmptyState, ErrorState, LoadMore, Loading, Row, Screen, Section } from '../ui/components';
import { Enter } from '../ui/Motion';
import { fonts, useColors } from '../theme';
import { describeEvent } from './ActivityScreen';
import { formatDay } from './groupData';
import { t } from '../i18n';

/** "Just now", "12m ago", "3h ago", then the date. */
function when(iso: string, now = Date.now()): string {
  const mins = Math.floor((now - Date.parse(iso)) / 60000);
  if (mins < 1) {
    return t('Just now');
  }
  if (mins < 60) {
    return t('{count}m ago', { count: mins });
  }
  if (mins < 24 * 60) {
    return t('{count}h ago', { count: Math.floor(mins / 60) });
  }
  return formatDay(iso);
}

/**
 * What other people did in your groups. Items newer than the last visit sit
 * under "New" with a dot; opening the screen marks them seen, which clears
 * Home's bell.
 */
export function NotificationsScreen() {
  const c = useColors();
  const { userId } = useAuth();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { data, error, loading, refreshing, refresh } = useResource('activity', () => fetchActivity());
  const [olderNames, setOlderNames] = useState<Record<string, string>>({});
  const pager = usePager(
    data?.events ?? null,
    data?.more ?? false,
    async loaded => {
      const page = await fetchActivity(loaded[loaded.length - 1]);
      setOlderNames(prev => ({ ...prev, ...page.names }));
      return { items: page.events, more: page.more };
    },
    userId ?? '',
  );

  // The last visit, read once as the screen opens: what's newer stays "New"
  // while you're here, even though it's marked seen straight away.
  const [since, setSince] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (userId) {
      activitySeenAt(userId).then(setSince, () => setSince(null));
    }
  }, [userId]);
  const newest = data?.events[0]?.created_at;
  useEffect(() => {
    if (userId && newest && since !== undefined) {
      markActivitySeen(userId, newest);
    }
  }, [userId, newest, since]);

  if (loading && !data) {
    return <Loading label={t('Loading notifications')} />;
  }
  if (!data) {
    return <ErrorState message={error?.userMessage ?? t('Notifications could not be loaded.')} onRetry={refresh} secondaryLabel={t('Go back')} onSecondary={() => nav.goBack()} />;
  }
  const nameOf = (id: string) => (id === userId ? t('You') : data.names[id] ?? olderNames[id] ?? t('A former member'));
  const theirs = pager.items.filter(e => e.actor_user_id !== userId);
  const cutoff = since ? Date.parse(since) : Infinity;
  const fresh = theirs.filter(e => Date.parse(e.created_at) > cutoff);
  const earlier = theirs.filter(e => Date.parse(e.created_at) <= cutoff);

  const open = (e: ActivityEvent) =>
    e.entity_type === 'expense'
      ? nav.navigate('Expense', { groupId: e.group_id, expenseId: e.entity_id })
      : nav.navigate('Group', { groupId: e.group_id, name: e.group?.name });

  const row = (e: ActivityEvent, i: number, unread: boolean) => (
    <Enter key={e.id} index={i < 30 ? i : 0}>
      <Row
        title={describeEvent(e, nameOf)}
        titleStyle={unread ? styles.unread : undefined}
        subtitle={`${e.group?.name ?? t('Group')} · ${when(e.created_at)}`}
        left={<Avatar userId={e.actor_user_id} name={nameOf(e.actor_user_id)} size={36} />}
        right={unread ? <View style={[styles.dot, { backgroundColor: c.link }]} /> : undefined}
        onPress={() => open(e)}
        accessibilityLabel={`${unread ? `${t('New')}. ` : ''}${describeEvent(e, nameOf)}, ${e.group?.name ?? t('Group')}, ${when(e.created_at)}`}
      />
    </Enter>
  );

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.link} />}
      onScroll={pager.onScroll}
      scrollEventThrottle={200}>
      {error ? <Banner icon="offline" text={`${error.userMessage} ${t('Showing saved data.')}`} /> : null}
      {theirs.length === 0 ? (
        <EmptyState icon="bell" title={t('No notifications yet')} body={t("You'll see what others add to your groups.")} />
      ) : (
        <>
          {fresh.length ? <Section title={t('New')}>{fresh.map((e, i) => row(e, i, true))}</Section> : null}
          {earlier.length ? <Section title={fresh.length ? t('Earlier') : undefined}>{earlier.map((e, i) => row(e, fresh.length + i, false))}</Section> : null}
        </>
      )}
      <LoadMore {...pager} label={t('notifications')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  unread: { fontFamily: fonts.semibold },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
