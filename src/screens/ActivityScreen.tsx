import React, { useEffect, useState } from 'react';
import { RefreshControl } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ActivityEvent, fetchActivity } from '../data/api';
import { formatMoney, toMinor } from '../domain/money';
import type { RootStackParamList } from '../navigation/types';
import { markActivitySeen } from '../state/activitySeen';
import { useAuth } from '../state/auth';
import { usePager } from '../state/usePager';
import { useResource } from '../state/useResource';
import { Banner, EmptyState, ErrorState, LoadMore, Loading, Avatar, Row, Screen, Section } from '../ui/components';
import { Enter } from '../ui/Motion';
import { SyncBanner } from '../ui/SyncBanner';
import { useColors } from '../theme';
import { formatDay } from './groupData';

function money(meta: Record<string, unknown>): string {
  const a = meta.amount_minor;
  const cur = meta.currency;
  return (typeof a === 'number' || typeof a === 'string') && typeof cur === 'string' ? ` · ${formatMoney(toMinor(a), cur)}` : '';
}

/** One plain sentence per audit event. */
export function describeEvent(e: ActivityEvent, nameOf: (id: string) => string): string {
  const who = nameOf(e.actor_user_id);
  const m = e.metadata ?? {};
  const title = typeof m.title === 'string' ? `"${m.title}"` : 'an expense';
  switch (`${e.entity_type}:${e.action}`) {
    case 'group:created': return `${who} created the group`;
    case 'group:updated': return `${who} updated the group details`;
    case 'group:archived': return `${who} archived the group`;
    case 'invite:created': return `${who} created an invite code`;
    case 'invite:revoked': return `${who} revoked an invite code`;
    case 'member:joined': return `${who} joined`;
    case 'member:left': return `${who} left`;
    case 'member:added': return `${who} added ${nameOf(e.entity_id)}`;
    case 'member:removed': return `${who} removed ${nameOf(e.entity_id)}`;
    case 'member:role_changed': return `${who} made ${nameOf(e.entity_id)} ${m.role === 'admin' ? 'an admin' : 'a member'}`;
    case 'expense:created': return `${who} added ${title}${money(m)}`;
    case 'expense:updated': return `${who} edited ${title}`;
    case 'expense:voided': return `${who} deleted ${title}${money(m)}`;
    case 'settlement:recorded':
      return `${who} recorded that ${nameOf(String(m.from))} paid ${nameOf(String(m.to))}${money(m)}`;
    case 'settlement:reversed': return `${who} reversed a payment${money(m)}`;
    default: return `${who} made a change`;
  }
}

export function ActivityScreen() {
  const c = useColors();
  const { userId } = useAuth();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { data, error, loading, refreshing, refresh } = useResource('activity', () => fetchActivity());
  // Names of people who only appear on older pages.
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
  // Opening Activity clears Home's bell, up to the newest event shown here.
  const newest = data?.events[0]?.created_at;
  useEffect(() => {
    if (userId && newest) {
      markActivitySeen(userId, newest);
    }
  }, [userId, newest]);

  if (loading && !data) {
    return <Loading label="Loading activity" />;
  }
  if (!data) {
    return <ErrorState message={error?.userMessage ?? 'Activity could not be loaded.'} onRetry={refresh} secondaryLabel="Go back" onSecondary={() => nav.goBack()} />;
  }
  const nameOf = (id: string) => (id === userId ? 'You' : data.names[id] ?? olderNames[id] ?? 'A former member');

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.link} />}
      onScroll={pager.onScroll}
      scrollEventThrottle={200}>
      <SyncBanner />
      {error ? <Banner icon="offline" text={`${error.userMessage} Showing saved data.`} /> : null}
      {pager.items.length === 0 ? (
        <EmptyState icon="clock" title="Nothing here yet" body="Changes in your groups (new expenses, edits, payments, people joining) show up here." />
      ) : (
        <Section title="Recent">
          {pager.items.map((e, i) => (
            <Enter key={e.id} index={i < 30 ? i : 0}>
              <Row
                title={describeEvent(e, nameOf)}
                subtitle={`${e.group?.name ?? 'Group'} · ${formatDay(e.created_at)}`}
                left={<Avatar userId={e.actor_user_id} name={nameOf(e.actor_user_id)} size={32} />}
                onPress={() =>
                  e.entity_type === 'expense'
                    ? nav.navigate('Expense', { groupId: e.group_id, expenseId: e.entity_id })
                    : nav.navigate('Group', { groupId: e.group_id, name: e.group?.name })
                }
              />
            </Enter>
          ))}
        </Section>
      )}
      <LoadMore {...pager} label="activity" />
    </Screen>
  );
}
