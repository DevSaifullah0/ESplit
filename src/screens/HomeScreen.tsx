// Dashboard: where you stand across every group, what to do next, and what
// changed recently. Every figure comes from the server's balance RPC. The
// overall balance is shown in your own currency: balances in other currencies
// are converted at the market rate for display (marked "≈"); the records and
// payments themselves always stay in each group's currency.
import React, { useMemo } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import ReAnimated, { FadeIn } from 'react-native-reanimated';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { fetchActivity, fetchGroups, GroupSummary } from '../data/api';
import { DEFAULT_CURRENCY } from '../domain/currencies';
import { formatMoney, toMinor } from '../domain/money';
import type { RootStackParamList } from '../navigation/types';
import { useUnreadActivity } from '../state/activitySeen';
import { useAuth } from '../state/auth';
import { approx, toHome, useFx } from '../state/fx';
import { useStartAction } from '../state/startAction';
import { useResource } from '../state/useResource';
import { GroupAvatar } from '../ui/GroupAvatar';
import { Icon } from '../ui/Icon';
import {
  ActionTile, Approx, Avatar, Banner, Button, Card, describeNet, EmptyState, ErrorState, GradientCard, Loading, Row, Section,
  SectionHeader, TabScreen, toneColor,
} from '../ui/components';
import { SyncBanner } from '../ui/SyncBanner';
import { Enter } from '../ui/Motion';
import { Tappable } from '../ui/Tappable';
import { ThemeSwitch } from '../ui/ThemeSwitch';
import { fonts, radius, space, tabular, type, useColors } from '../theme';
import { describeEvent } from './ActivityScreen';
import { Totals, totalsByCurrency } from '../domain/insights';
import { formatDay } from './groupData';

type Nav = NativeStackNavigationProp<RootStackParamList>;
function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function BalanceHero({ totals, fallbackCurrency }: { totals: Totals[]; fallbackCurrency: string }) {
  const c = useColors();
  const fx = useFx();
  // Everything in your own currency: other currencies are converted at the
  // market rate (display only). Without a rate, fall back to showing each
  // currency as recorded: your default first, then where money is owed.
  const combined = useMemo(() => {
    let owed = 0n;
    let owe = 0n;
    for (const t of totals) {
      const a = toHome(t.owed, t.currency, fx);
      const b = toHome(t.owe, t.currency, fx);
      if (a === null || b === null) {
        return null;
      }
      owed += a;
      owe += b;
    }
    return { currency: fx.home, owed, owe };
  }, [totals, fx]);
  const converted = totals.filter(t => t.currency !== fx.home && t.owed + t.owe > 0n);
  const main = combined ??
    totals.find(t => t.currency === fallbackCurrency && t.owed + t.owe > 0n) ??
    totals.find(t => t.owed + t.owe > 0n) ?? { currency: fallbackCurrency, owed: 0n, owe: 0n };
  const net = main.owed - main.owe;
  const others = combined ? [] : totals.filter(t => t !== main && t.owed - t.owe !== 0n);
  const d = describeNet(net, main.currency, true);
  const headline = net === 0n ? formatMoney(0n, main.currency) : formatMoney(net < 0n ? -net : net, main.currency);
  return (
    <GradientCard>
      <View accessible accessibilityLabel={`Overall balance. ${d.text}. You owe ${formatMoney(main.owe, main.currency)}. You're owed ${formatMoney(main.owed, main.currency)}.`}>
        <Text style={[type.label, { color: c.onHeroSecondary }]}>Overall balance</Text>
        {/* Keyed on the figure: a new balance fades in whole; no in-between amounts are ever shown. */}
        <ReAnimated.Text
          key={headline}
          entering={FadeIn.duration(320)}
          style={[styles.heroAmount, tabular, { color: c.onHero }]}
          numberOfLines={1}
          adjustsFontSizeToFit>
          {headline}
        </ReAnimated.Text>
        {net !== 0n ? <Approx minor={net} currency={main.currency} color={c.onHeroSecondary} style={type.callout} /> : null}
        <Text style={[type.callout, { color: net > 0n ? c.heroOwed : net < 0n ? c.heroOwe : c.onHeroSecondary, fontFamily: fonts.semibold }]}>
          {net > 0n ? 'In your favour' : net < 0n ? 'You owe overall' : "You're all settled up"}
        </Text>
        <View style={[styles.heroSplit, { borderTopColor: '#FFFFFF1F' }]}>
          <View style={styles.flex}>
            <View style={styles.heroLabel}>
              <Icon name="arrowUp" color={c.heroOwe} size={16} />
              <Text style={[type.caption, { color: c.onHeroSecondary }]}>You owe</Text>
            </View>
            <Text style={[type.headline, tabular, { color: c.onHero }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatMoney(main.owe, main.currency)}
            </Text>
            {main.owe !== 0n ? <Approx minor={main.owe} currency={main.currency} color={c.onHeroSecondary} /> : null}
          </View>
          <View style={[styles.heroDivider, { backgroundColor: '#FFFFFF1F' }]} />
          <View style={styles.flex}>
            <View style={styles.heroLabel}>
              <Icon name="arrowDown" color={c.heroOwed} size={16} />
              <Text style={[type.caption, { color: c.onHeroSecondary }]}>You're owed</Text>
            </View>
            <Text style={[type.headline, tabular, { color: c.onHero }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatMoney(main.owed, main.currency)}
            </Text>
            {main.owed !== 0n ? <Approx minor={main.owed} currency={main.currency} color={c.onHeroSecondary} /> : null}
          </View>
        </View>
      </View>
      {combined && converted.length ? (
        <Text style={[type.footnote, tabular, { color: c.onHeroSecondary }]}>
          ≈ Includes{' '}
          {converted
            .map(t => {
              const n = t.owed - t.owe;
              return n === 0n ? formatMoney(t.owed, t.currency) : formatMoney(n < 0n ? -n : n, t.currency);
            })
            .join(', ')}{' '}
          converted at today's rate
        </Text>
      ) : null}
      {others.length ? (
        <Text style={[type.footnote, tabular, { color: c.onHeroSecondary }]}>
          Also{' '}
          {others
            .map(t => {
              const n = t.owed - t.owe;
              const est = approx(n, t.currency, fx);
              const amount = `${formatMoney(n > 0n ? n : -n, t.currency)}${est ? ` (${est})` : ''}`;
              return n > 0n ? `${amount} owed to you` : `${amount} you owe`;
            })
            .join(' · ')}
        </Text>
      ) : null}
    </GradientCard>
  );
}

/** One group as a full-width row: picture, name, where you stand. */
function GroupRow({ g, onPress }: { g: GroupSummary; onPress: () => void }) {
  const c = useColors();
  const lines = g.my_balances.length ? g.my_balances : [{ currency: g.base_currency, net_minor: 0 }];
  const first = describeNet(toMinor(lines[0].net_minor), lines[0].currency, true);
  const tone = toneColor(c, first.tone);
  return (
    <Tappable
      onPress={onPress}
      scaleTo={0.98}
      accessibilityRole="button"
      accessibilityLabel={`${g.name}. ${lines.map(l => describeNet(toMinor(l.net_minor), l.currency, true).text).join('. ')}`}
      style={[styles.groupRow, { backgroundColor: c.surface, borderColor: c.border }]}>
      <GroupAvatar group={g} size={46} />
      <View style={styles.groupText}>
        <Text style={[type.headline, { color: c.textPrimary }]} numberOfLines={1}>
          {g.name}
        </Text>
        <View style={styles.groupNet}>
          <Icon name={first.tone === 'owe' ? 'arrowUp' : first.tone === 'owed' ? 'arrowDown' : 'check'} color={tone} size={14} />
          <Text style={[type.footnote, tabular, styles.flex, { color: tone, fontFamily: fonts.semibold }]} numberOfLines={1}>
            {first.text}
            {lines.length > 1 ? ` +${lines.length - 1} more` : ''}
          </Text>
        </View>
        {toMinor(lines[0].net_minor) !== 0n ? <Approx minor={toMinor(lines[0].net_minor)} currency={lines[0].currency} /> : null}
      </View>
      <Icon name="chevron" color={c.textSecondary} size={16} />
    </Tappable>
  );
}

/** Group rows this tall are shown before the list scrolls within itself. */
const GROUP_ROW_H = 78;
const GROUPS_VISIBLE = 4;

/** Opens Activity; the badge counts what other people did since it was last opened. */
function NotificationBell({ count, onPress }: { count: number; onPress: () => void }) {
  const c = useColors();
  const label = count > 9 ? '9+' : String(count);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `Notifications, ${count} new` : 'Notifications'}
      hitSlop={4}
      style={({ pressed }) => [styles.bell, { backgroundColor: c.surface, borderColor: c.border }, pressed && styles.pressed]}>
      <Icon name="bell" color={c.textPrimary} size={22} />
      {count > 0 ? (
        <View style={[styles.badge, { backgroundColor: c.primaryFill, borderColor: c.background }]}>
          <Text style={[styles.badgeText, tabular, { color: c.onPrimary }]} allowFontScaling={false}>
            {label}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function HomeScreen() {
  const c = useColors();
  const nav = useNavigation<Nav>();
  const start = useStartAction();
  const { profile, userId } = useAuth();
  const groupsRes = useResource('groups', fetchGroups);
  const activityRes = useResource('activity', fetchActivity);
  const unread = useUnreadActivity(userId, activityRes.data?.events);
  const groups = useMemo(() => groupsRes.data ?? [], [groupsRes.data]);
  const active = groups.filter(g => !g.archived_at);
  const totals = useMemo(() => totalsByCurrency(groups), [groups]);
  const firstName = profile?.display_name?.trim().split(/\s+/)[0];

  if (groupsRes.loading && !groupsRes.data) {
    return <Loading label="Loading your balances" />;
  }
  if (groupsRes.error && !groupsRes.data) {
    return <ErrorState message={groupsRes.error.userMessage} onRetry={groupsRes.refresh} />;
  }

  const refresh = async () => {
    await Promise.all([groupsRes.refresh(), activityRes.refresh()]);
  };
  const events = activityRes.data?.events.slice(0, 4) ?? [];
  const nameOf = (id: string) => (id === userId ? 'You' : activityRes.data?.names[id] ?? 'A former member');

  return (
    <TabScreen
      eyebrow={greeting()}
      title={firstName ?? 'Welcome'}
      right={
        <View style={styles.headActions}>
          <ThemeSwitch />
          <NotificationBell count={unread} onPress={() => nav.navigate('Activity')} />
          <Pressable onPress={() => nav.navigate('Profile')} accessibilityRole="button" accessibilityLabel="Profile" hitSlop={8}>
            <Avatar userId={userId ?? 'me'} name={profile?.display_name ?? '?'} size={44} ring={c.surface} photo={profile?.avatar_url} />
          </Pressable>
        </View>
      }
      refreshControl={<RefreshControl refreshing={groupsRes.refreshing} onRefresh={refresh} tintColor={c.link} />}>
      <SyncBanner />
      {groupsRes.error ? <Banner icon="offline" text={`${groupsRes.error.userMessage} Showing saved data.`} /> : null}

      <Enter>
        <BalanceHero totals={totals} fallbackCurrency={profile?.default_currency ?? DEFAULT_CURRENCY} />
      </Enter>

      <View style={styles.actions}>
        {(
          [
            ['plus', 'Add expense', () => start('expense')],
            ['swap', 'Settle up', () => start('settle')],
            ['users', 'New group', () => nav.navigate('CreateGroup')],
            ['link', 'Join', () => nav.navigate('JoinGroup')],
          ] as const
        ).map(([icon, label, go], i) => (
          <Enter key={label} index={i + 1} style={styles.flex}>
            <ActionTile icon={icon} label={label} onPress={go} />
          </Enter>
        ))}
      </View>

      {active.length === 0 ? (
        <Card padded>
          <EmptyState title="Start your first group" body="Make a group for a trip, your flat or a dinner, then add what each person paid.">
            <Button label="Create a group" icon="plus" onPress={() => nav.navigate('CreateGroup')} />
          </EmptyState>
        </Card>
      ) : (
        <View>
          <SectionHeader title="Your groups" action="See all" onAction={() => nav.navigate('Tabs', { screen: 'Groups' } as never)} />
          {/* Every group, top to bottom. Past four, the list scrolls vertically in place. */}
          <ScrollView
            style={active.length > GROUPS_VISIBLE ? { maxHeight: GROUP_ROW_H * GROUPS_VISIBLE + space.sm * (GROUPS_VISIBLE - 1) + GROUP_ROW_H / 2 } : undefined}
            contentContainerStyle={styles.groupList}
            scrollEnabled={active.length > GROUPS_VISIBLE}
            nestedScrollEnabled
            showsVerticalScrollIndicator={active.length > GROUPS_VISIBLE}
            accessibilityLabel="Your groups">
            {active.map((g, i) => (
              <Enter key={g.id} index={i < 6 ? i + 3 : 0}>
                <GroupRow g={g} onPress={() => nav.navigate('Group', { groupId: g.id, name: g.name })} />
              </Enter>
            ))}
          </ScrollView>
        </View>
      )}

      {events.length ? (
        <Section title="Recent activity" action="See all" onAction={() => nav.navigate('Activity')}>
          {events.map((e, i) => (
            <Enter key={e.id} index={i + 5}>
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
      ) : activityRes.error && active.length ? (
        // Balances loaded but the activity feed didn't: say so instead of silently hiding it.
        <Banner icon="alert" text="Recent activity couldn't be loaded." action="Retry" onAction={activityRes.refresh} />
      ) : null}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { transform: [{ scale: 0.98 }] },
  headActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  // Same 44pt circle as the avatar beside it.
  bell: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute', top: -3, right: -4, minWidth: 20, height: 20, borderRadius: 10, borderWidth: 2,
    paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14 },
  heroAmount: { fontFamily: fonts.bold, fontSize: 36, lineHeight: 44, letterSpacing: -0.8, marginTop: space.xs },
  heroSplit: { flexDirection: 'row', alignItems: 'center', marginTop: space.lg, paddingTop: space.lg, borderTopWidth: StyleSheet.hairlineWidth, gap: space.lg },
  heroDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch' },
  heroLabel: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginBottom: 2 },
  actions: { flexDirection: 'row', gap: space.sm },
  groupList: { gap: space.sm },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: GROUP_ROW_H, paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  groupText: { flex: 1, gap: 2 },
  groupNet: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
});
