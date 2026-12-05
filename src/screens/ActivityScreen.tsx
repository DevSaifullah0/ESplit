import React, { useState } from 'react';
import { RefreshControl } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ActivityEvent, fetchActivity } from '../data/api';
import { formatMoney, toMinor } from '../domain/money';
import type { RootStackParamList } from '../navigation/types';
import { useAuth } from '../state/auth';
import { usePager } from '../state/usePager';
import { useResource } from '../state/useResource';
import { Banner, EmptyState, ErrorState, LoadMore, Loading, Avatar, Row, Screen, Section } from '../ui/components';
import { Enter } from '../ui/Motion';
import { SyncBanner } from '../ui/SyncBanner';
import { useColors } from '../theme';
import { formatDay } from './groupData';
import { t } from '../i18n';

function money(meta: Record<string, unknown>): string {
  const a = meta.amount_minor;
  const cur = meta.currency;
  return (typeof a === 'number' || typeof a === 'string') && typeof cur === 'string' ? ` · ${formatMoney(toMinor(a), cur)}` : '';
}

/** One plain sentence per audit event. */
export function describeEvent(e: ActivityEvent, nameOf: (id: string) => string): string {
  const who = nameOf(e.actor_user_id);
  const m = e.metadata ?? {};
  const title = typeof m.title === 'string' ? `"${m.title}"` : t('an expense');
  switch (`${e.entity_type}:${e.action}`) {
    case 'group:created': return t('{who} created the group', { who });
    case 'group:updated': return t('{who} updated the group details', { who });
    case 'group:archived': return t('{who} archived the group', { who });
    case 'group:unarchived': return t('{who} unarchived the group', { who });
    case 'invite:created': return t('{who} created an invite code', { who });
    case 'invite:revoked': return t('{who} revoked an invite code', { who });
    case 'member:joined': return t('{who} joined', { who });
    case 'member:left': return t('{who} left', { who });
    case 'member:added': return t('{who} added {name}', { who, name: nameOf(e.entity_id) });
    case 'member:removed': return t('{who} removed {name}', { who, name: nameOf(e.entity_id) });
    case 'member:role_changed': return m.role === 'admin' ? t('{who} made {name} an admin', { who, name: nameOf(e.entity_id) }) : t('{who} made {name} a member', { who, name: nameOf(e.entity_id) });
    case 'expense:created': return t('{who} added {title}', { who, title }) + money(m);
    case 'expense:updated': return t('{who} edited {title}', { who, title });
    case 'expense:voided': return t('{who} deleted {title}', { who, title }) + money(m);
    case 'settlement:recorded':
      return t('{who} recorded that {from} paid {to}', { who, from: nameOf(String(m.from)), to: nameOf(String(m.to)) }) + money(m);
    case 'settlement:reversed': return t('{who} reversed a payment', { who }) + money(m);
    default: return t('{who} made a change', { who });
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

  if (loading && !data) {
    return <Loading label={t('Loading activity')} />;
  }
  if (!data) {
    return <ErrorState message={error?.userMessage ?? t('Activity could not be loaded.')} onRetry={refresh} secondaryLabel={t('Go back')} onSecondary={() => nav.goBack()} />;
  }
  const nameOf = (id: string) => (id === userId ? t('You') : data.names[id] ?? olderNames[id] ?? t('A former member'));

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.link} />}
      onScroll={pager.onScroll}
      scrollEventThrottle={200}>
      <SyncBanner />
      {error ? <Banner icon="offline" text={`${error.userMessage} ${t('Showing saved data.')}`} /> : null}
      {pager.items.length === 0 ? (
        <EmptyState icon="clock" title={t('Nothing here yet')} body={t('Changes in your groups show up here.')} />
      ) : (
        <Section title={t('Recent')}>
          {pager.items.map((e, i) => (
            <Enter key={e.id} index={i < 30 ? i : 0}>
              <Row
                title={describeEvent(e, nameOf)}
                subtitle={`${e.group?.name ?? t('Group')} · ${formatDay(e.created_at)}`}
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
      <LoadMore {...pager} label={t('activity')} />
    </Screen>
  );
}
