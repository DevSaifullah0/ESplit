import React, { useLayoutEffect, useMemo } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { fetchGroupExpenses } from '../data/api';
import { formatMoney, toMinor } from '../domain/money';
import { myPosition, type MyPosition } from '../domain/split';
import type { ScreenProps } from '../navigation/types';
import { useAuth } from '../state/auth';
import { useRateNote } from '../state/fx';
import { usePager } from '../state/usePager';
import { useSync } from '../state/sync';
import { GroupAvatar } from '../ui/GroupAvatar';
import { Icon } from '../ui/Icon';
import { Enter } from '../ui/Motion';
import {
  Amount, Approx, Avatar, AvatarStack, BalanceRail, Banner, Button, describeNet, EmptyState, ErrorState, GradientCard, Loading,
  LoadMore, RailLegend, Row, Screen, Section, Tag, toneColor,
} from '../ui/components';
import { SyncBanner } from '../ui/SyncBanner';
import { fonts, minTouch, space, tabular, type, useColors } from '../theme';
import { formatDay, nameMap, useGroup, useGroupRealtime } from './groupData';

function HeaderButton({ icon, label, onPress }: { icon: 'users' | 'settings'; label: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8} style={styles.headerBtn}>
      <Icon name={icon} color={c.link} />
    </Pressable>
  );
}

export function GroupScreen({ navigation, route }: ScreenProps<'Group'>) {
  const { groupId } = route.params;
  const c = useColors();
  const { userId } = useAuth();
  const { items } = useSync();
  const { data, error, loading, refreshing, refresh } = useGroup(groupId);
  useGroupRealtime(groupId);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: data?.group.name ?? route.params.name ?? 'Group',
      headerRight: () => (
        <View style={{ flexDirection: 'row' }}>
          <HeaderButton icon="users" label="Members" onPress={() => navigation.navigate('Members', { groupId })} />
          <HeaderButton icon="settings" label="Group settings" onPress={() => navigation.navigate('GroupSettings', { groupId })} />
        </View>
      ),
    });
  }, [navigation, data?.group.name, route.params.name, groupId]);

  const view = useMemo(() => {
    if (!data) {
      return null;
    }
    const nameOf = nameMap(data.members);
    const cur = data.group.base_currency;
    const nets = new Map(data.balances.filter(b => b.currency === cur).map(b => [b.user_id, toMinor(b.net_minor)]));
    const rails = data.members
      .filter(m => m.status === 'active' || (nets.get(m.user_id) ?? 0n) !== 0n)
      .map(m => ({ m, net: nets.get(m.user_id) ?? 0n }))
      .sort((a, b) => (a.m.user_id === userId ? -1 : b.m.user_id === userId ? 1 : a.net > b.net ? -1 : a.net < b.net ? 1 : 0));
    const maxAbs = rails.reduce((mx, r) => (r.net < 0n ? -r.net : r.net) > mx ? (r.net < 0n ? -r.net : r.net) : mx, 0n);
    const myNet = nets.get(userId ?? '') ?? 0n;
    const mine = describeNet(myNet, cur, true);
    const pending = items.filter(i => i.group_id === groupId);
    // From every live expense's amount, not just the loaded page.
    // (A group cached by an older app version has no expenseAmounts yet; use what it has.)
    const amounts = data.expenseAmounts ?? data.expenses.filter(e => !e.deleted_at);
    const spent = amounts.filter(e => e.currency === cur).reduce((a, e) => a + toMinor(e.amount_minor), 0n);
    return { nameOf, cur, rails, maxAbs, myNet, mine, pending, spent };
  }, [data, items, userId, groupId]);
  const rateNote = useRateNote(data?.group.base_currency ?? '');
  const pager = usePager(
    data?.expenses ?? null,
    data?.moreExpenses ?? false,
    async loaded => {
      const page = await fetchGroupExpenses(groupId, loaded.length);
      return { items: page.expenses, more: page.more };
    },
    groupId,
  );

  if (loading && !data) {
    return <Loading label="Loading group" />;
  }
  if (!data || !view) {
    return (
      <ErrorState
        title={error?.code === 'NOT_FOUND' ? 'Group not available' : undefined}
        message={error?.code === 'NOT_FOUND' ? "It may have been removed, or you're no longer a member." : error?.userMessage ?? 'This group could not be loaded.'}
        onRetry={refresh}
        secondaryLabel="Go back"
        onSecondary={() => navigation.goBack()}
      />
    );
  }

  const { group, settlements } = data;
  const expenses = pager.items;
  const archived = !!group.archived_at;
  const pendingExpenses = view.pending.filter(i => i.operation === 'create_expense');
  const pendingPayments = view.pending.filter(i => i.operation === 'record_settlement');
  const activeCount = data.members.filter(m => m.status === 'active').length;

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.link} />}
      onScroll={pager.onScroll}
      scrollEventThrottle={200}>
      <SyncBanner groupId={groupId} />
      {error ? <Banner icon="offline" text={`${error.userMessage} Showing saved data.`} /> : null}
      {archived ? <Banner icon="alert" text="This group is archived. You can read it, but not add to it." /> : null}

      <Enter>
        <GradientCard>
          <View accessible accessibilityRole="summary" accessibilityLabel={`${view.mine.text}. ${activeCount} ${activeCount === 1 ? 'member' : 'members'}. ${formatMoney(view.spent, view.cur)} spent in total.`}>
            <View style={styles.heroTop}>
              <Text style={[type.label, styles.flex, { color: c.onHeroSecondary }]}>Your position</Text>
              <GroupAvatar group={group} size={40} />
            </View>
            <Text style={[styles.heroText, { color: c.onHero }]} numberOfLines={2} adjustsFontSizeToFit>
              {view.mine.text}
            </Text>
            {view.myNet !== 0n ? <Approx minor={view.myNet} currency={view.cur} color={c.onHeroSecondary} style={type.callout} /> : null}
            {group.description ? (
              <Text style={[type.footnote, { color: c.onHeroSecondary }]} numberOfLines={2}>
                {group.description}
              </Text>
            ) : null}
            <View style={[styles.heroFoot, { borderTopColor: '#FFFFFF1F' }]}>
              <AvatarStack
                people={data.members.filter(m => m.status === 'active').map(m => ({ id: m.user_id, name: m.profile?.display_name ?? '?' }))}
                ring={c.heroFrom}
              />
              <Text style={[type.footnote, styles.flex, { color: c.onHeroSecondary }]}>
                {activeCount} {activeCount === 1 ? 'member' : 'members'}
              </Text>
              <View style={styles.spent}>
                <Text style={[type.caption, { color: c.onHeroSecondary }]}>Total spent</Text>
                <Text style={[type.headline, tabular, { color: c.onHero }]}>{formatMoney(view.spent, view.cur)}</Text>
                {view.spent !== 0n ? <Approx minor={view.spent} currency={view.cur} color={c.onHeroSecondary} /> : null}
              </View>
            </View>
          </View>
        </GradientCard>
      </Enter>

      {!archived ? (
        <Enter index={1} style={styles.actions}>
          <View style={{ flex: 1 }}>
            <Button label="Add expense" icon="plus" onPress={() => navigation.navigate('ExpenseForm', { groupId })} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="Settle up" kind="secondary" icon="swap" onPress={() => navigation.navigate('SettleUp', { groupId })} />
          </View>
        </Enter>
      ) : null}

      <Enter index={2}>
        <Section
          title="Balances"
          footer={[
            pendingPayments.length ? `${pendingPayments.length === 1 ? '1 recorded payment is' : `${pendingPayments.length} recorded payments are`} waiting to sync and not in these balances yet.` : null,
            rateNote,
          ].filter(Boolean).join(' ') || undefined}>
          {view.rails.map(r => (
            <BalanceRail
              key={r.m.user_id}
              userId={r.m.user_id}
              name={r.m.profile?.display_name ?? 'Former member'}
              net={r.net}
              maxAbs={view.maxAbs}
              currency={view.cur}
              you={r.m.user_id === userId}
              departed={r.m.status !== 'active'}
            />
          ))}
          <RailLegend />
          <Row
            title="Settlement history"
            subtitle={settlements.length ? `${settlements.length} recorded` : 'None yet'}
            onPress={() => navigation.navigate('Settlements', { groupId })}
            chevron
          />
        </Section>
      </Enter>

      {expenses.length === 0 && pendingExpenses.length === 0 ? (
        activeCount < 2 ? (
          <EmptyState title="Invite your group" body="Expenses are split between members. Invite people with a link first.">
            <Button label="Invite members" icon="users" onPress={() => navigation.navigate('Members', { groupId })} />
          </EmptyState>
        ) : (
          <EmptyState title="No expenses yet" body="Add the first thing someone paid for and ESplit works out who owes whom." />
        )
      ) : (
        <Section title="Expenses">
          {pendingExpenses.map(i =>
            i.operation === 'create_expense' ? (
              <Row
                key={i.id}
                title={i.payload.title}
                subtitle={`Paid by ${view.nameOf(i.payload.paid_by)} · ${formatDay(i.payload.expense_date)}`}
                left={<Avatar userId={i.payload.paid_by} name={view.nameOf(i.payload.paid_by)} />}
                onPress={() => navigation.navigate('SyncQueue')}
                accessibilityHint="Opens the sync queue"
                right={
                  <View style={styles.amountCol}>
                    <Amount minor={toMinor(i.payload.amount_minor)} currency={i.payload.currency} />
                    {i.status === 'failed' ? <Tag label="Couldn't save" tone="failed" /> : <Tag label="Waiting to sync" tone="pending" />}
                  </View>
                }
              />
            ) : null,
          )}
          {expenses.map((e, i) => {
            const voided = !!e.deleted_at;
            const payer = view.nameOf(e.paid_by);
            const pos = voided || !userId ? null : positionText(
              myPosition(e.paid_by, toMinor(e.amount_minor), e.splits.map(x => ({ user_id: x.user_id, share_minor: toMinor(x.share_minor) })), userId),
              e.currency,
            );
            return (
              <Enter key={e.id} index={i < 25 ? i + 3 : 0}>
                <Row
                  title={e.title}
                  titleStyle={voided ? styles.struck : undefined}
                  subtitle={`Paid by ${payer} · ${formatDay(e.expense_date)}`}
                  left={<Avatar userId={e.paid_by} name={payer} departed={voided} />}
                  onPress={() => navigation.navigate('Expense', { groupId, expenseId: e.id })}
                  accessibilityLabel={`${e.title}${voided ? ', deleted' : ''}. ${payer} paid ${formatMoney(toMinor(e.amount_minor), e.currency)}.${pos ? ` ${pos.text}.` : ''} ${formatDay(e.expense_date)}`}
                  right={
                    <View style={styles.amountCol}>
                      <Amount minor={toMinor(e.amount_minor)} currency={e.currency} struck={voided} />
                      {pos ? (
                        <Text style={[type.caption, tabular, { color: pos.tone === 'zero' ? c.textSecondary : toneColor(c, pos.tone) }]} numberOfLines={1}>
                          {pos.text}
                        </Text>
                      ) : null}
                      {voided ? null : <Approx minor={toMinor(e.amount_minor)} currency={e.currency} />}
                      {voided ? <Tag label="Deleted" tone="muted" /> : null}
                    </View>
                  }
                />
              </Enter>
            );
          })}
        </Section>
      )}
      {expenses.length ? <LoadMore {...pager} label="expenses" /> : null}
    </Screen>
  );
}

/** The viewer's side of one expense, in words, so direction never rests on colour. */
function positionText(p: MyPosition, currency: string): { text: string; tone: 'owe' | 'owed' | 'zero' } {
  switch (p.kind) {
    case 'lent':
      return { text: `You lent ${formatMoney(p.minor, currency)}`, tone: 'owed' };
    case 'borrowed':
      return { text: `You borrowed ${formatMoney(p.minor, currency)}`, tone: 'owe' };
    case 'paidOwn':
      return { text: 'Only your share', tone: 'zero' };
    case 'none':
      return { text: 'Not involved', tone: 'zero' };
  }
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  actions: { flexDirection: 'row', gap: space.md },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  heroText: { fontFamily: fonts.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.6, marginTop: space.xs },
  heroFoot: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.lg, paddingTop: space.lg, borderTopWidth: StyleSheet.hairlineWidth },
  spent: { alignItems: 'flex-end' },
  headerBtn: { minWidth: minTouch, minHeight: minTouch, alignItems: 'center', justifyContent: 'center' },
  amountCol: { alignItems: 'flex-end', gap: space.xs, maxWidth: '50%' },
  struck: { textDecorationLine: 'line-through', opacity: 0.6 },
});
