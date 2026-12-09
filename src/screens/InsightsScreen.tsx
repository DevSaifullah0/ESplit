// Where your money went, in your own currency: this month against last month,
// month by month, by group, and your biggest expenses. Amounts in other currencies
// are converted at the market rate for display ("≈"); records never change.
// Bars use one hue; every value that matters is also written as text.
import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, Share, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { fetchGroups, fetchInsightExpenses, fetchOpenBalances } from '../data/api';
import { analyze, Insights, MonthBucket, rangeStart } from '../domain/insights';
import { formatMoney, minorToInput, toMinor } from '../domain/money';
import { categoryOf } from '../domain/categories';
import { getCurrency } from '../domain/currencies';
import { myTransfers, MyTransfer } from '../domain/settle';
import { reminderText } from '../domain/summary';
import type { RootStackParamList } from '../navigation/types';
import { useAuth } from '../state/auth';
import { toHome, useFx } from '../state/fx';
import { useResource } from '../state/useResource';
import { Avatar, Banner, Button, Card, Chips, EmptyState, ErrorState, GradientCard, Loading, Row, SectionHeader, TabScreen } from '../ui/components';
import { useOpenPaywall } from '../ui/Premium';
import { useExport } from '../ui/useExport';
import { usePremium } from '../state/premium';
import { Icon, IconName } from '../ui/Icon';
import { Enter } from '../ui/Motion';
import { fonts, radius, space, tabular, type, useColors } from '../theme';
import { formatDay } from './groupData';
import { t, tk } from '../i18n';

type Range = '3' | '6' | '12';
const RANGES: { value: Range; label: string }[] = [
  { value: '3', label: tk('3 months') },
  { value: '6', label: tk('6 months') },
  { value: '12', label: tk('12 months') },
];

const pct = (part: bigint, whole: bigint) => (whole === 0n ? 0 : Number((part * 100n) / whole));

/** This month, and how it compares with last month. */
function MonthHero({ s, currency, approx }: { s: Insights; currency: string; approx: boolean }) {
  const c = useColors();
  const up = s.change !== null && s.change > 0;
  const compare =
    s.change === null || s.lastMonth === 0n
      ? t('Nothing last month')
      : s.change === 0
        ? t('Same as last month')
        : up
          ? t('{percent}% more than last month', { percent: Math.abs(s.change) })
          : t('{percent}% less than last month', { percent: Math.abs(s.change) });
  return (
    <GradientCard>
      <View accessible accessibilityLabel={`${t('You spent {amount} this month.', { amount: formatMoney(s.thisMonth, currency) })} ${compare}.`}>
        <Text style={[type.label, { color: c.onHeroSecondary }]}>{t('Spent this month')}</Text>
        <Text style={[styles.heroAmount, tabular, { color: c.onHero }]} numberOfLines={1} adjustsFontSizeToFit>
          {approx ? '≈ ' : ''}
          {formatMoney(s.thisMonth, currency)}
        </Text>
        <View style={[styles.heroChip, { backgroundColor: '#FFFFFF1A' }]}>
          {s.change ? <Icon name={up ? 'arrowUp' : 'arrowDown'} color={up ? c.heroOwe : c.heroOwed} size={14} /> : null}
          <Text style={[type.footnote, { color: c.onHero, fontFamily: fonts.semibold }]}>{compare}</Text>
        </View>
      </View>
    </GradientCard>
  );
}

export function MonthlyBars({ months, currency, average }: { months: MonthBucket[]; currency: string; average: bigint }) {
  const c = useColors();
  const [picked, setPicked] = useState(months.length - 1);
  const max = months.reduce((m, b) => (b.share > m ? b.share : m), average);
  const sel = months[Math.min(picked, months.length - 1)];
  const dense = months.length > 6;
  const avgH = max === 0n ? 0 : Number((average * 1000n) / max) / 10;
  return (
    <Card padded>
      <View style={styles.pairRow}>
        <View style={styles.flex}>
          <Text style={[type.footnote, { color: c.textSecondary }]}>{sel.label}</Text>
          <Text style={[type.title2, tabular, { color: c.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit accessibilityLiveRegion="polite">
            {formatMoney(sel.share, currency)}
          </Text>
        </View>
        <View style={styles.legend}>
          <View style={[styles.avgSwatch, { borderColor: c.textSecondary }]} />
          <Text style={[type.caption, { color: c.textSecondary }]}>{t('Avg {amount}', { amount: formatMoney(average, currency) })}</Text>
        </View>
      </View>
      <View style={styles.chart}>
        <View style={[styles.baseline, { backgroundColor: c.border }]} />
        {average > 0n ? (
          <View pointerEvents="none" style={[styles.avgLine, { bottom: `${avgH}%`, borderColor: c.textSecondary }]} />
        ) : null}
        {months.map((m, i) => {
          const h = max === 0n ? 0 : Number((m.share * 1000n) / max) / 10; // 0..100
          const on = i === picked;
          return (
            <Pressable
              key={m.key}
              onPress={() => setPicked(i)}
              style={styles.barSlot}
              accessibilityRole="button"
              accessibilityLabel={`${m.label}: ${formatMoney(m.share, currency)}`}
              accessibilityState={{ selected: on }}>
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.bar,
                    { height: `${Math.max(h, m.share > 0n ? 3 : 0)}%`, backgroundColor: c.chart[0], opacity: on ? 1 : 0.5 },
                  ]}
                />
              </View>
              <Text
                style={[styles.barLabel, { color: on ? c.textPrimary : c.textSecondary, fontFamily: on ? fonts.semibold : fonts.regular }]}
                allowFontScaling={false}>
                {dense ? m.label[0] : m.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

/** One bar per row, longest first, each with its share written out. */
export function ShareBars({ rows, total, currency }: { rows: { key: string; label: string; icon?: IconName; share: bigint }[]; total: bigint; currency: string }) {
  const c = useColors();
  const max = rows[0]?.share ?? 0n;
  return (
    <Card padded style={styles.groupList}>
      {rows.slice(0, 6).map(r => {
        const w = max === 0n ? 0 : Number((r.share * 1000n) / max) / 10;
        return (
          <View key={r.key} style={styles.groupRow} accessible accessibilityLabel={`${r.label}: ${formatMoney(r.share, currency)}, ${t('{percent} percent', { percent: pct(r.share, total) })}`}>
            <View style={styles.groupHead}>
              {r.icon ? <Icon name={r.icon} color={c.link} size={18} /> : null}
              <Text style={[type.callout, styles.flex, { color: c.textPrimary, fontFamily: fonts.medium }]} numberOfLines={1}>
                {r.label}
              </Text>
              <Text style={[type.footnote, tabular, { color: c.textSecondary }]}>{pct(r.share, total)}%</Text>
              <Text style={[type.callout, tabular, { color: c.textPrimary, fontFamily: fonts.semibold }]}>{formatMoney(r.share, currency)}</Text>
            </View>
            <View style={[styles.hTrack, { backgroundColor: c.surfaceMuted }]}>
              <View style={[styles.hBar, { width: `${Math.max(w, 2)}%`, backgroundColor: c.chart[0] }]} />
            </View>
          </View>
        );
      })}
    </Card>
  );
}

/** People you should pay, or who should pay you: one row each, tap to settle. */
function SettleList({ title, rows, nameOf, groupOf, onOpen }: { title: string; rows: MyTransfer[]; nameOf: (id: string) => string; groupOf: (id: string) => string; onOpen: (t: MyTransfer) => void }) {
  const c = useColors();
  if (!rows.length) {
    return null;
  }
  const color = rows[0].direction === 'in' ? c.success : c.danger;
  return (
    <>
      <SectionHeader title={title} />
      <Card>
        {rows.map(x => (
          <Row
            key={`${x.groupId}-${x.userId}-${x.currency}`}
            title={nameOf(x.userId)}
            subtitle={groupOf(x.groupId)}
            left={<Avatar userId={x.userId} name={nameOf(x.userId)} size={36} />}
            right={
              <View style={styles.amountCol}>
                <Text style={[type.callout, tabular, { color, fontFamily: fonts.semibold }]}>{formatMoney(x.amount_minor, x.currency)}</Text>
                {x.direction === 'in' ? (
                  <Pressable
                    onPress={() =>
                      Share.share({ message: reminderText(nameOf(x.userId), x.amount_minor, x.currency, groupOf(x.groupId)) }).catch(() => {})
                    }
                    accessibilityRole="button"
                    accessibilityLabel={t('Remind {name}', { name: nameOf(x.userId) })}
                    hitSlop={10}
                    style={({ pressed }) => [styles.remind, { borderColor: c.border, opacity: pressed ? 0.6 : 1 }]}>
                    <Icon name="message" color={c.link} size={14} />
                    <Text style={[type.caption, { color: c.link, fontFamily: fonts.semibold }]}>{t('Remind')}</Text>
                  </Pressable>
                ) : null}
              </View>
            }
            onPress={() => onOpen(x)}
            accessibilityLabel={x.direction === 'in' ? t('{name} owes you {amount} in {group}', { name: nameOf(x.userId), amount: formatMoney(x.amount_minor, x.currency), group: groupOf(x.groupId) }) : t('You owe {name} {amount} in {group}', { name: nameOf(x.userId), amount: formatMoney(x.amount_minor, x.currency), group: groupOf(x.groupId) })}
            accessibilityHint={t('Opens settle up')}
            chevron
          />
        ))}
      </Card>
    </>
  );
}

export function InsightsScreen() {
  const c = useColors();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { userId } = useAuth();
  const fx = useFx();
  const [picked, setPicked] = useState<Range>('6');
  const premium = usePremium();
  const openPaywall = useOpenPaywall();
  const exporter = useExport({ title: t('My expenses') });
  // 6 and 12 months are Premium; the free plan keeps the 3-month view.
  const extended = premium.can('insights_extended');
  const range: Range = extended ? picked : '3';
  const setRange = (r: Range) => (r === '3' || extended ? setPicked(r) : openPaywall('insights_extended'));
  // Always fetch a full year (plus the month before) so switching ranges is instant and works offline.
  const since = rangeStart(13);
  const res = useResource(`insights:${since}`, () => fetchInsightExpenses(since));
  const groupsRes = useResource('groups', fetchGroups);
  const openRes = useResource('groups:open-balances', fetchOpenBalances);

  const s = useMemo(
    () => (userId ? analyze(res.data ?? [], userId, Number(range), (m, cur) => toHome(m, cur, fx), fx.home) : null),
    [res.data, userId, range, fx],
  );
  const names = useMemo(() => new Map((groupsRes.data ?? []).map(g => [g.id, g.name])), [groupsRes.data]);
  const nameOf = (id: string) => names.get(id) ?? t('Group');
  const transfers = useMemo(
    () =>
      userId && openRes.data
        ? myTransfers(
            openRes.data.map(g => ({ groupId: g.groupId, balances: g.balances.map(b => ({ ...b, net_minor: toMinor(b.net_minor) })) })),
            userId,
          )
        : [],
    [openRes.data, userId],
  );
  const personOf = (id: string) => openRes.data?.[0]?.names[id] ?? t('Someone');
  const groupNameOf = (id: string) => openRes.data?.find(g => g.groupId === id)?.groupName ?? nameOf(id);
  const settle = (x: MyTransfer) =>
    nav.navigate('SettleUp', {
      groupId: x.groupId,
      from: x.direction === 'out' ? userId ?? undefined : x.userId,
      to: x.direction === 'out' ? x.userId : userId ?? undefined,
      amount: minorToInput(x.amount_minor, getCurrency(x.currency).exponent),
    });

  if (res.loading && !res.data) {
    return <Loading label={t('Loading insights')} />;
  }
  if (res.error && !res.data) {
    return <ErrorState message={res.error.userMessage} onRetry={res.refresh} />;
  }

  const cur = fx.home;
  return (
    <TabScreen
      title={t('Insights')}
      refreshControl={
        <RefreshControl
          refreshing={res.refreshing}
          onRefresh={() => {
            res.refresh();
            openRes.refresh();
          }}
          tintColor={c.link}
        />
      }>
      {res.error ? <Banner icon="offline" text={`${res.error.userMessage} ${t('Showing saved data.')}`} /> : null}
      {transfers.length ? (
        <Enter>
          <SettleList title={t("You'll get")} rows={transfers.filter(x => x.direction === 'in')} nameOf={personOf} groupOf={groupNameOf} onOpen={settle} />
          <SettleList title={t('You owe')} rows={transfers.filter(x => x.direction === 'out')} nameOf={personOf} groupOf={groupNameOf} onOpen={settle} />
        </Enter>
      ) : null}
      <Chips
        label={t('Time range')}
        value={range}
        options={RANGES.map(r => ({ ...r, label: t(r.label), icon: r.value !== '3' && !extended ? ('lock' as const) : undefined }))}
        onChange={setRange}
      />
      {s?.skipped.length ? (
        <Banner
          icon="offline"
          text={t('{currencies} not included: no exchange rate yet.', { currencies: s.skipped.join(', ') })}
        />
      ) : null}
      {!s || s.count === 0 ? (
        <EmptyState
          icon="chart"
          title={t('No spending to show yet')}
          body={t("Your spending shows up here once you're in an expense.")}
        />
      ) : (
        <>
          <Enter>
            <MonthHero s={s} currency={cur} approx={s.converted} />
          </Enter>

          <Enter index={1}>
            <SectionHeader title={t('Month by month')} />
            <MonthlyBars key={`${range}-${cur}`} months={s.months} currency={cur} average={s.monthlyAverage} />
          </Enter>

          {s.top.length ? (
            <Enter index={2}>
              <SectionHeader title={t('Biggest expenses')} />
              <Card>
                {s.top.map((x, i) => (
                  <Row
                    key={x.id}
                    title={x.title}
                    subtitle={`${nameOf(x.groupId)} · ${formatDay(x.date)}`}
                    left={
                      <View style={[styles.rank, { backgroundColor: c.surfaceMuted }]}>
                        <Text style={[type.headline, { color: c.link }]}>{i + 1}</Text>
                      </View>
                    }
                    right={
                      <View style={styles.amountCol}>
                        <Text style={[type.callout, tabular, { color: c.textPrimary, fontFamily: fonts.semibold }]}>{formatMoney(x.share, cur)}</Text>
                        {x.currency !== cur ? (
                          <Text style={[type.caption, tabular, { color: c.textSecondary }]}>{t('of {amount}', { amount: formatMoney(x.amount, x.currency) })}</Text>
                        ) : null}
                      </View>
                    }
                    onPress={() => nav.navigate('Expense', { groupId: x.groupId, expenseId: x.id })}
                    chevron
                  />
                ))}
              </Card>
            </Enter>
          ) : null}

          {s.categories.some(k => k.category !== 'other') ? (
            <Enter index={3}>
              <SectionHeader title={t('By category')} />
              <ShareBars
                rows={s.categories.map(k => ({ key: k.category, label: t(categoryOf(k.category).label), icon: categoryOf(k.category).icon, share: k.share }))}
                total={s.share}
                currency={cur}
              />
            </Enter>
          ) : null}

          {s.groups.length ? (
            <Enter index={4}>
              <SectionHeader title={t('By group')} />
              <ShareBars rows={s.groups.map(g => ({ key: g.groupId, label: nameOf(g.groupId), share: g.share }))} total={s.share} currency={cur} />
            </Enter>
          ) : null}

          <Button
            label={t('Export my expenses')}
            kind="secondary"
            icon={exporter.allowed ? 'share' : 'lock'}
            busy={exporter.busy}
            onPress={exporter.start}
            accessibilityHint={exporter.allowed ? t('CSV or PDF of your share of every expense') : t('Part of ESplit Premium')}
          />
          <Text style={[type.footnote, { color: c.textSecondary }]}>
            {t('Your share of each expense, whoever paid.')}
            {s.converted ? ` ${t('Other currencies ≈ {currency} at market rate.', { currency: cur })}` : ''}
          </Text>
        </>
      )}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  heroAmount: { fontFamily: fonts.bold, fontSize: 38, lineHeight: 46, letterSpacing: -1, marginTop: space.xs },
  heroChip: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: space.xs, marginTop: space.sm, marginBottom: space.xs, paddingHorizontal: space.md, paddingVertical: space.xs + 2, borderRadius: radius.full },
  pairRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.lg },
  legend: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingTop: space.xs },
  avgSwatch: { width: 14, borderTopWidth: 1.5, borderStyle: 'dashed' },
  chart: { flexDirection: 'row', height: 168, marginTop: space.lg, alignItems: 'flex-end', gap: space.xs },
  baseline: { position: 'absolute', left: 0, right: 0, bottom: 22, height: StyleSheet.hairlineWidth },
  // Positioned inside the bar area (above the 22pt label strip) by percentage of its height.
  avgLine: { position: 'absolute', left: 0, right: 0, marginBottom: 22, borderTopWidth: 1.5, borderStyle: 'dashed', opacity: 0.6, zIndex: 1 },
  barSlot: { flex: 1, height: '100%', alignItems: 'center', gap: space.xs },
  barTrack: { flex: 1, width: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '70%', maxWidth: 28, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  barLabel: { fontSize: 11, lineHeight: 14 },
  rank: { width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  amountCol: { alignItems: 'flex-end', gap: space.xs + 2 },
  remind: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.sm + 2, paddingVertical: space.xs, borderRadius: radius.full, borderWidth: StyleSheet.hairlineWidth },
  groupList: { gap: space.lg },
  groupRow: { gap: space.xs + 2 },
  groupHead: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
  hTrack: { height: 8, borderRadius: radius.full, overflow: 'hidden' },
  hBar: { height: 8, borderRadius: radius.full },
});
