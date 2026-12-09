import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { Pressable, RefreshControl, Share, StyleSheet, Text, View } from 'react-native';
import { fetchGroupExpenses } from '../data/api';
import { categoryOf } from '../domain/categories';
import { formatMoney, toMinor } from '../domain/money';
import { myPosition, type MyPosition } from '../domain/split';
import { groupSummaryText } from '../domain/summary';
import type { ScreenProps } from '../navigation/types';
import { useAuth } from '../state/auth';
import { useRateNote } from '../state/fx';
import { usePager } from '../state/usePager';
import { useSync } from '../state/sync';
import { usePremium } from '../state/premium';
import { historyFloor } from '../domain/entitlements';
import { PremiumLock } from '../ui/Premium';
import { useExport } from '../ui/useExport';
import { GroupAvatar } from '../ui/GroupAvatar';
import { Icon } from '../ui/Icon';
import { Enter } from '../ui/Motion';
import {
  Amount, Approx, Avatar, AvatarStack, BalanceRail, Banner, Button, describeNet, EmptyState, ErrorState, GradientCard, Loading,
  LoadMore, RailLegend, Row, Screen, Section, Tag, toneColor,
} from '../ui/components';
import { SyncBanner } from '../ui/SyncBanner';
import { fonts, minTouch, radius, space, tabular, type, useColors } from '../theme';
import { formatDay, nameMap, useGroup, useGroupRealtime } from './groupData';
import { t, tn } from '../i18n';

function HeaderButton({ icon, label, onPress }: { icon: 'users' | 'settings' | 'share'; label: string; onPress: () => void }) {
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
  // The header is set once per name; it calls the latest summary through this ref.
  const shareSummary = useRef(() => {});

  useLayoutEffect(() => {
    navigation.setOptions({
      title: data?.group.name ?? route.params.name ?? t('Group'),
      headerRight: () => (
        <View style={{ flexDirection: 'row' }}>
          <HeaderButton icon="share" label={t('Share summary')} onPress={() => shareSummary.current()} />
          <HeaderButton icon="users" label={t('Members')} onPress={() => navigation.navigate('Members', { groupId })} />
          <HeaderButton icon="settings" label={t('Group settings')} onPress={() => navigation.navigate('GroupSettings', { groupId })} />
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
  shareSummary.current = () => {
    if (!data || !view) {
      return;
    }
    const nets = data.balances.filter(b => b.currency === view.cur).map(b => ({ user_id: b.user_id, net_minor: toMinor(b.net_minor) }));
    Share.share({ message: groupSummaryText(data.group.name, view.cur, view.spent, nets, view.nameOf) }).catch(() => {});
  };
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
  const premium = usePremium();
  const exporter = useExport({ groupId, title: data ? t('{group} report', { group: data.group.name }) : undefined });
  const fullHistory = premium.can('history_unlimited', groupId);
  // Older expenses exist but aren't readable on the free plan when the server's
  // totals are larger than what the (fully loaded) list adds up to.
  const hiddenHistory = useMemo(() => {
    if (fullHistory || !data || data.moreExpenses || pager.more) {
      return false;
    }
    const seen = new Map<string, bigint>();
    for (const e of pager.items) {
      if (!e.deleted_at) {
        seen.set(e.currency, (seen.get(e.currency) ?? 0n) + toMinor(e.amount_minor));
      }
    }
    return (data.expenseAmounts ?? []).some(a => toMinor(a.amount_minor) > (seen.get(a.currency) ?? 0n));
  }, [fullHistory, data, pager.items, pager.more]);

  if (loading && !data) {
    return <Loading label={t('Loading group')} />;
  }
  if (!data || !view) {
    return (
      <ErrorState
        title={error?.code === 'NOT_FOUND' ? t('Group not available') : undefined}
        message={error?.code === 'NOT_FOUND' ? t("It may have been removed, or you're no longer a member.") : error?.userMessage ?? t('This group could not be loaded.')}
        onRetry={refresh}
        secondaryLabel={t('Go back')}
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
  const amAdmin = data.members.some(m => m.user_id === userId && m.status === 'active' && m.role === 'admin');

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.link} />}
      onScroll={pager.onScroll}
      scrollEventThrottle={200}>
      <SyncBanner groupId={groupId} />
      {error ? <Banner icon="offline" text={`${error.userMessage} ${t('Showing saved data.')}`} /> : null}
      {archived ? (
        amAdmin ? (
          <Banner icon="alert" text={t('Archived. Read only.')} action={t('Unarchive')} onAction={() => navigation.navigate('GroupSettings', { groupId })} />
        ) : (
          <Banner icon="alert" text={t('Archived. Read only.')} />
        )
      ) : null}

      <Enter>
        <GradientCard>
          <View accessible accessibilityRole="summary" accessibilityLabel={`${view.mine.text}. ${tn(activeCount, '{count} member', '{count} members')}. ${t('{amount} spent in total.', { amount: formatMoney(view.spent, view.cur) })}`}>
            <View style={styles.heroTop}>
              <Text style={[type.label, styles.flex, { color: c.onHeroSecondary }]}>{t('Your position')}</Text>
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
                <Text style={[type.caption, { color: c.onHeroSecondary }]}>{t('Total spent')}</Text>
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
            <Button label={t('Add expense')} icon="plus" onPress={() => navigation.navigate('ExpenseForm', { groupId })} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={t('Settle up')} kind="secondary" icon="swap" onPress={() => navigation.navigate('SettleUp', { groupId })} />
          </View>
        </Enter>
      ) : null}

      <Enter index={2}>
        <Section
          title={t('Balances')}
          footer={[
            pendingPayments.length ? tn(pendingPayments.length, '1 recorded payment is waiting to sync, not counted yet.', '{count} recorded payments are waiting to sync, not counted yet.') : null,
            rateNote,
          ].filter(Boolean).join(' ') || undefined}>
          {view.rails.map(r => (
            <BalanceRail
              key={r.m.user_id}
              userId={r.m.user_id}
              name={r.m.profile?.display_name ?? t('Former member')}
              net={r.net}
              maxAbs={view.maxAbs}
              currency={view.cur}
              you={r.m.user_id === userId}
              departed={r.m.status !== 'active'}
            />
          ))}
          <RailLegend />
          <Row
            title={t('Group insights')}
            subtitle={premium.can('insights_group', groupId) ? t('Spending by month, category and who paid') : t('Part of Premium')}
            left={<Icon name={premium.can('insights_group', groupId) ? 'chart' : 'lock'} color={premium.can('insights_group', groupId) ? c.link : c.textSecondary} size={22} />}
            onPress={() => navigation.navigate('GroupInsights', { groupId })}
            chevron
          />
          <Row
            title={t('Group report')}
            subtitle={exporter.allowed ? t('Expenses, payments and balances as CSV or PDF') : t('Part of Premium')}
            left={<Icon name={exporter.allowed ? 'list' : 'lock'} color={exporter.allowed ? c.link : c.textSecondary} size={22} />}
            onPress={exporter.busy ? undefined : exporter.start}
            chevron
          />
          <Row
            title={t('Settlement history')}
            subtitle={settlements.length ? t('{count} recorded', { count: settlements.length }) : t('None yet')}
            onPress={() => navigation.navigate('Settlements', { groupId })}
            chevron
          />
        </Section>
      </Enter>

      {expenses.length === 0 && pendingExpenses.length === 0 && hiddenHistory ? null : expenses.length === 0 && pendingExpenses.length === 0 ? (
        activeCount < 2 ? (
          <EmptyState title={t('Invite your group')} body={t('Add people to start splitting.')}>
            <Button label={t('Invite members')} icon="users" onPress={() => navigation.navigate('Members', { groupId })} />
          </EmptyState>
        ) : (
          <EmptyState title={t('No expenses yet')} />
        )
      ) : (
        <Section title={t('Expenses')}>
          {pendingExpenses.map(i =>
            i.operation === 'create_expense' ? (
              <Row
                key={i.id}
                title={i.payload.title}
                subtitle={`${t('Paid by {name}', { name: view.nameOf(i.payload.paid_by) })} · ${formatDay(i.payload.expense_date)}`}
                left={<Avatar userId={i.payload.paid_by} name={view.nameOf(i.payload.paid_by)} />}
                onPress={() => navigation.navigate('SyncQueue')}
                accessibilityHint={t('Opens the sync queue')}
                right={
                  <View style={styles.amountCol}>
                    <Amount minor={toMinor(i.payload.amount_minor)} currency={i.payload.currency} />
                    {i.status === 'failed' ? <Tag label={t("Couldn't save")} tone="failed" /> : <Tag label={t('Waiting to sync')} tone="pending" />}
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
                  subtitle={`${t('Paid by {name}', { name: payer })} · ${formatDay(e.expense_date)}`}
                  left={
                    e.category ? (
                      <View style={[styles.categoryTile, { backgroundColor: c.surfaceMuted }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                        <Icon name={categoryOf(e.category).icon} color={voided ? c.textSecondary : c.link} size={20} />
                      </View>
                    ) : (
                      <Avatar userId={e.paid_by} name={payer} departed={voided} />
                    )
                  }
                  onPress={() => navigation.navigate('Expense', { groupId, expenseId: e.id })}
                  accessibilityLabel={`${e.title}${voided ? `, ${t('deleted')}` : ''}. ${t('{name} paid {amount}.', { name: payer, amount: formatMoney(toMinor(e.amount_minor), e.currency) })}${pos ? ` ${pos.text}.` : ''} ${formatDay(e.expense_date)}`}
                  right={
                    <View style={styles.amountCol}>
                      <Amount minor={toMinor(e.amount_minor)} currency={e.currency} struck={voided} />
                      {pos ? (
                        <Text style={[type.caption, tabular, { color: pos.tone === 'zero' ? c.textSecondary : toneColor(c, pos.tone) }]} numberOfLines={1}>
                          {pos.text}
                        </Text>
                      ) : null}
                      {voided ? null : <Approx minor={toMinor(e.amount_minor)} currency={e.currency} />}
                      {voided ? <Tag label={t('Deleted')} tone="muted" /> : null}
                    </View>
                  }
                />
              </Enter>
            );
          })}
        </Section>
      )}
      {expenses.length ? <LoadMore {...pager} label={t('expenses')} /> : null}
      {hiddenHistory ? (
        <View style={{ gap: space.sm }}>
          <Text style={[type.footnote, { color: c.textSecondary }]}>
            {t('Expenses before {date} aren\'t shown on the free plan. Nothing is deleted: they still count in every balance and total, and Group Premium shows them all.', {
              date: formatDay(historyFloor(premium.ent, Date.now(), groupId) ?? ''),
            })}
          </Text>
          <PremiumLock feature="history_unlimited" groupId={groupId} compact />
        </View>
      ) : null}
    </Screen>
  );
}

/** The viewer's side of one expense, in words, so direction never rests on colour. */
function positionText(p: MyPosition, currency: string): { text: string; tone: 'owe' | 'owed' | 'zero' } {
  switch (p.kind) {
    case 'lent':
      return { text: t('You lent {amount}', { amount: formatMoney(p.minor, currency) }), tone: 'owed' };
    case 'borrowed':
      return { text: t('You borrowed {amount}', { amount: formatMoney(p.minor, currency) }), tone: 'owe' };
    case 'paidOwn':
      return { text: t('Only your share'), tone: 'zero' };
    case 'none':
      return { text: t('Not involved'), tone: 'zero' };
  }
}

const styles = StyleSheet.create({
  categoryTile: { width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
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
