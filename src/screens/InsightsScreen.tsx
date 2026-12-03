// Where your money went, in your own currency: how this month compares with
// last month and your average, what you fronted for others, your biggest
// expenses, the day and group you spend most in. Amounts in other currencies
// are converted at the market rate for display ("≈"); records never change.
// Bars use one hue; every value that matters is also written as text.
import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { fetchGroups, fetchInsightExpenses } from '../data/api';
import { analyze, Insights, MonthBucket, rangeStart, WEEKDAYS } from '../domain/insights';
import { formatMoney } from '../domain/money';
import type { RootStackParamList } from '../navigation/types';
import { useAuth } from '../state/auth';
import { toHome, useFx } from '../state/fx';
import { useResource } from '../state/useResource';
import { Banner, Card, Chips, EmptyState, ErrorState, GradientCard, Loading, Row, SectionHeader, TabScreen } from '../ui/components';
import { Icon, IconName } from '../ui/Icon';
import { Enter } from '../ui/Motion';
import { fonts, radius, space, tabular, type, useColors } from '../theme';
import { formatDay } from './groupData';

type Range = '3' | '6' | '12';
const RANGES: { value: Range; label: string }[] = [
  { value: '3', label: '3 months' },
  { value: '6', label: '6 months' },
  { value: '12', label: '12 months' },
];

const pct = (part: bigint, whole: bigint) => (whole === 0n ? 0 : Number((part * 100n) / whole));

/** This month against last month and against your usual month. */
function MonthHero({ s, currency, approx }: { s: Insights; currency: string; approx: boolean }) {
  const c = useColors();
  const up = s.change !== null && s.change > 0;
  const vsAvg = s.monthlyAverage === 0n ? null : pct(s.thisMonth, s.monthlyAverage) - 100;
  const prefix = approx ? '≈ ' : '';
  return (
    <GradientCard>
      <View
        accessible
        accessibilityLabel={`This month your share is ${formatMoney(s.thisMonth, currency)}.${
          s.change === null ? '' : ` ${Math.abs(s.change)} percent ${up ? 'more' : 'less'} than last month.`
        }`}>
        <Text style={[type.label, { color: c.onHeroSecondary }]}>Your share this month</Text>
        <Text style={[styles.heroAmount, tabular, { color: c.onHero }]} numberOfLines={1} adjustsFontSizeToFit>
          {prefix}
          {formatMoney(s.thisMonth, currency)}
        </Text>
        <View style={styles.heroChips}>
          {s.change !== null && s.change !== 0 ? (
            <View style={[styles.heroChip, { backgroundColor: '#FFFFFF1A' }]}>
              <Icon name={up ? 'arrowUp' : 'arrowDown'} color={up ? c.heroOwe : c.heroOwed} size={14} />
              <Text style={[type.footnote, { color: c.onHero, fontFamily: fonts.semibold }]}>
                {Math.abs(s.change)}% vs last month
              </Text>
            </View>
          ) : (
            <View style={[styles.heroChip, { backgroundColor: '#FFFFFF1A' }]}>
              <Text style={[type.footnote, { color: c.onHero, fontFamily: fonts.semibold }]}>
                {s.lastMonth === 0n ? 'Nothing last month' : 'Same as last month'}
              </Text>
            </View>
          )}
        </View>
        <View style={[styles.heroSplit, { borderTopColor: '#FFFFFF1F' }]}>
          <View style={styles.flex}>
            <Text style={[type.caption, { color: c.onHeroSecondary }]}>Last month</Text>
            <Text style={[type.headline, tabular, { color: c.onHero }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatMoney(s.lastMonth, currency)}
            </Text>
          </View>
          <View style={[styles.heroDivider, { backgroundColor: '#FFFFFF1F' }]} />
          <View style={styles.flex}>
            <Text style={[type.caption, { color: c.onHeroSecondary }]}>Monthly average</Text>
            <Text style={[type.headline, tabular, { color: c.onHero }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatMoney(s.monthlyAverage, currency)}
            </Text>
          </View>
        </View>
        {vsAvg !== null && s.thisMonth > 0n ? (
          <Text style={[type.footnote, { color: c.onHeroSecondary }]}>
            {vsAvg === 0 ? 'Right on your usual month.' : vsAvg > 0 ? `${vsAvg}% above your usual month.` : `${-vsAvg}% below your usual month.`}
          </Text>
        ) : null}
      </View>
    </GradientCard>
  );
}

/** Your share against what you paid up front. */
function PaidVsShare({ s, currency }: { s: Insights; currency: string }) {
  const c = useColors();
  const diff = s.paid - s.share;
  const total = s.paid > s.share ? s.paid : s.share;
  const shareW = total === 0n ? 0 : pct(s.share, total);
  const paidW = total === 0n ? 0 : pct(s.paid, total);
  return (
    <Card padded style={styles.cardGap}>
      <View style={styles.pairRow}>
        <View style={styles.flex}>
          <Text style={[type.caption, { color: c.textSecondary }]}>Your share</Text>
          <Text style={[type.title2, tabular, { color: c.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatMoney(s.share, currency)}
          </Text>
        </View>
        <View style={styles.flex}>
          <Text style={[type.caption, { color: c.textSecondary }]}>You paid</Text>
          <Text style={[type.title2, tabular, { color: c.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatMoney(s.paid, currency)}
          </Text>
        </View>
      </View>
      <View style={styles.compare} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[styles.hTrack, { backgroundColor: c.surfaceMuted }]}>
          <View style={[styles.hBar, { width: `${Math.max(shareW, 2)}%`, backgroundColor: c.chart[1] ?? c.chart[0] }]} />
        </View>
        <View style={[styles.hTrack, { backgroundColor: c.surfaceMuted }]}>
          <View style={[styles.hBar, { width: `${Math.max(paidW, 2)}%`, backgroundColor: c.chart[0] }]} />
        </View>
      </View>
      <Text style={[type.footnote, { color: c.textSecondary }]}>
        {diff > 0n
          ? `You fronted ${formatMoney(diff, currency)} for others over ${s.count} ${s.count === 1 ? 'expense' : 'expenses'}.`
          : diff < 0n
            ? `Others covered ${formatMoney(-diff, currency)} of your share over ${s.count} ${s.count === 1 ? 'expense' : 'expenses'}.`
            : `You paid exactly your share over ${s.count} ${s.count === 1 ? 'expense' : 'expenses'}.`}
      </Text>
    </Card>
  );
}

function MonthlyBars({ months, currency, average }: { months: MonthBucket[]; currency: string; average: bigint }) {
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
          <Text style={[type.title2, tabular, { color: c.textPrimary }]} accessibilityLiveRegion="polite">
            {formatMoney(sel.share, currency)}
          </Text>
        </View>
        <View style={styles.legend}>
          <View style={[styles.avgSwatch, { borderColor: c.textSecondary }]} />
          <Text style={[type.caption, { color: c.textSecondary }]}>Avg {formatMoney(average, currency)}</Text>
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

function Highlight({ icon, title, value, note }: { icon: IconName; title: string; value: string; note: string }) {
  const c = useColors();
  return (
    <Card padded style={styles.highlight}>
      <View style={[styles.hlIcon, { backgroundColor: c.surfaceMuted }]}>
        <Icon name={icon} color={c.link} size={18} />
      </View>
      <Text style={[type.caption, { color: c.textSecondary }]}>{title}</Text>
      <Text style={[type.headline, { color: c.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={[type.footnote, { color: c.textSecondary }]} numberOfLines={2}>
        {note}
      </Text>
    </Card>
  );
}

function GroupBars({ rows, total, currency, nameOf }: { rows: { groupId: string; share: bigint }[]; total: bigint; currency: string; nameOf: (id: string) => string }) {
  const c = useColors();
  const max = rows[0]?.share ?? 0n;
  return (
    <Card padded style={styles.groupList}>
      {rows.slice(0, 6).map(r => {
        const w = max === 0n ? 0 : Number((r.share * 1000n) / max) / 10;
        return (
          <View key={r.groupId} style={styles.groupRow} accessible accessibilityLabel={`${nameOf(r.groupId)}: ${formatMoney(r.share, currency)}, ${pct(r.share, total)} percent`}>
            <View style={styles.groupHead}>
              <Text style={[type.callout, styles.flex, { color: c.textPrimary, fontFamily: fonts.medium }]} numberOfLines={1}>
                {nameOf(r.groupId)}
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

export function InsightsScreen() {
  const c = useColors();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { userId } = useAuth();
  const fx = useFx();
  const [range, setRange] = useState<Range>('6');
  // Always fetch a full year (plus the month before) so switching ranges is instant and works offline.
  const since = rangeStart(13);
  const res = useResource(`insights:${since}`, () => fetchInsightExpenses(since));
  const groupsRes = useResource('groups', fetchGroups);

  const s = useMemo(
    () => (userId ? analyze(res.data ?? [], userId, Number(range), (m, cur) => toHome(m, cur, fx), fx.home) : null),
    [res.data, userId, range, fx],
  );
  const names = useMemo(() => new Map((groupsRes.data ?? []).map(g => [g.id, g.name])), [groupsRes.data]);
  const nameOf = (id: string) => names.get(id) ?? 'Group';

  if (res.loading && !res.data) {
    return <Loading label="Loading insights" />;
  }
  if (res.error && !res.data) {
    return <ErrorState message={res.error.userMessage} onRetry={res.refresh} />;
  }

  const cur = fx.home;
  const topGroup = s?.groups[0];
  return (
    <TabScreen
      title="Insights"
      eyebrow={`Last ${range} months · ${cur}`}
      refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={c.link} />}>
      {res.error ? <Banner icon="offline" text={`${res.error.userMessage} Showing saved data.`} /> : null}
      <Chips label="Time range" value={range} options={RANGES} onChange={setRange} />
      {s?.skipped.length ? (
        <Banner
          icon="offline"
          text={`Expenses in ${s.skipped.join(', ')} aren't included: there's no exchange rate yet. Connect to the internet to include them.`}
        />
      ) : null}
      {!s || s.count === 0 ? (
        <EmptyState
          icon="chart"
          title="No spending to show yet"
          body="Once expenses you're part of are added to a group, you'll see how your months compare, your biggest expenses and where your money goes."
        />
      ) : (
        <>
          <Enter>
            <MonthHero s={s} currency={cur} approx={s.converted} />
          </Enter>

          <Enter index={1}>
            <PaidVsShare s={s} currency={cur} />
          </Enter>

          <Enter index={2}>
            <SectionHeader title="Month by month" />
            <MonthlyBars key={`${range}-${cur}`} months={s.months} currency={cur} average={s.monthlyAverage} />
          </Enter>

          <Enter index={3}>
            <SectionHeader title="Highlights" />
            <View style={styles.highlights}>
              <Highlight
                icon="calendar"
                title="Busiest day"
                value={s.busiestWeekday === null ? '—' : WEEKDAYS[s.busiestWeekday]}
                note={s.busiestWeekday === null ? 'Nothing yet' : `${pct(s.weekdays[s.busiestWeekday], s.share)}% of your share`}
              />
              <Highlight
                icon="users"
                title="Top group"
                value={topGroup ? nameOf(topGroup.groupId) : '—'}
                note={topGroup ? `${pct(topGroup.share, s.share)}% of your share` : 'Nothing yet'}
              />
              <Highlight icon="wallet" title="Per expense" value={formatMoney(s.perExpense, cur)} note="Your average share" />
              <Highlight
                icon="list"
                title="Expenses"
                value={String(s.count)}
                note={`About ${Math.max(1, Math.round(s.count / Number(range)))} a month`}
              />
            </View>
          </Enter>

          {s.top.length ? (
            <Enter index={4}>
              <SectionHeader title="Your biggest expenses" />
              <Card>
                {s.top.map((t, i) => (
                  <Row
                    key={t.id}
                    title={t.title}
                    subtitle={`${nameOf(t.groupId)} · ${formatDay(t.date)}`}
                    left={
                      <View style={[styles.rank, { backgroundColor: c.surfaceMuted }]}>
                        <Text style={[type.headline, { color: c.link }]}>{i + 1}</Text>
                      </View>
                    }
                    right={
                      <View style={styles.amountCol}>
                        <Text style={[type.callout, tabular, { color: c.textPrimary, fontFamily: fonts.semibold }]}>{formatMoney(t.share, cur)}</Text>
                        {t.currency !== cur ? (
                          <Text style={[type.caption, tabular, { color: c.textSecondary }]}>of {formatMoney(t.amount, t.currency)}</Text>
                        ) : null}
                      </View>
                    }
                    onPress={() => nav.navigate('Expense', { groupId: t.groupId, expenseId: t.id })}
                    chevron
                  />
                ))}
              </Card>
            </Enter>
          ) : null}

          {s.groups.length ? (
            <Enter index={5}>
              <SectionHeader title="By group" />
              <GroupBars rows={s.groups} total={s.share} currency={cur} nameOf={nameOf} />
            </Enter>
          ) : null}

          <Text style={[type.footnote, { color: c.textSecondary }]}>
            Your share is what you owe for each expense, whoever paid. Deleted expenses aren't counted.
            {s.converted ? ` Amounts in other currencies are converted to ${cur} at the market rate (≈); the expenses themselves keep their own currency.` : ''}
          </Text>
        </>
      )}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  heroAmount: { fontFamily: fonts.bold, fontSize: 38, lineHeight: 46, letterSpacing: -1, marginTop: space.xs },
  heroChips: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
  heroChip: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, paddingVertical: space.xs + 2, borderRadius: radius.full },
  heroSplit: { flexDirection: 'row', marginTop: space.lg, paddingTop: space.lg, borderTopWidth: StyleSheet.hairlineWidth, gap: space.lg, marginBottom: space.sm },
  heroDivider: { width: StyleSheet.hairlineWidth },
  cardGap: { gap: space.md },
  pairRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.lg },
  compare: { gap: space.xs + 2 },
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
  highlights: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  highlight: { flexBasis: '47%', flexGrow: 1, gap: 2 },
  hlIcon: { width: 32, height: 32, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', marginBottom: space.xs },
  rank: { width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  amountCol: { alignItems: 'flex-end', gap: 2 },
  groupList: { gap: space.lg },
  groupRow: { gap: space.xs + 2 },
  groupHead: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
  hTrack: { height: 8, borderRadius: radius.full, overflow: 'hidden' },
  hBar: { height: 8, borderRadius: radius.full },
});
