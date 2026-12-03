// Where your money went: your share of shared spending over time and by group.
// Real expenses only, one currency at a time, never converted. Bars use one
// hue; every value that matters is also written as text.
import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { fetchGroups, fetchInsightExpenses } from '../data/api';
import { currenciesOf, rangeStart, summarize } from '../domain/insights';
import { formatMoney } from '../domain/money';
import { useAuth } from '../state/auth';
import { useResource } from '../state/useResource';
import { Banner, Card, Chips, EmptyState, ErrorState, Loading, SectionHeader, TabScreen } from '../ui/components';
import { fonts, radius, space, tabular, type, useColors } from '../theme';

type Range = '3' | '6' | '12';
const RANGES: { value: Range; label: string }[] = [
  { value: '3', label: '3 months' },
  { value: '6', label: '6 months' },
  { value: '12', label: '12 months' },
];

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  const c = useColors();
  return (
    <Card padded style={styles.stat}>
      <Text style={[type.caption, { color: c.textSecondary }]}>{label}</Text>
      <Text style={[type.title2, tabular, { color: c.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {note ? <Text style={[type.footnote, { color: c.textSecondary }]}>{note}</Text> : null}
    </Card>
  );
}

function MonthlyBars({ months, currency }: { months: { key: string; label: string; share: bigint }[]; currency: string }) {
  const c = useColors();
  const [picked, setPicked] = useState(months.length - 1);
  const max = months.reduce((m, b) => (b.share > m ? b.share : m), 0n);
  const sel = months[Math.min(picked, months.length - 1)];
  const dense = months.length > 6;
  return (
    <Card padded>
      <Text style={[type.footnote, { color: c.textSecondary }]}>{sel.label}</Text>
      <Text style={[type.title2, tabular, { color: c.textPrimary }]} accessibilityLiveRegion="polite">
        {formatMoney(sel.share, currency)}
      </Text>
      <View style={styles.chart}>
        <View style={[styles.baseline, { backgroundColor: c.border }]} />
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
                    { height: `${Math.max(h, m.share > 0n ? 3 : 0)}%`, backgroundColor: c.chart[0], opacity: on ? 1 : 0.55 },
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

function GroupBars({ rows, currency, nameOf }: { rows: { groupId: string; share: bigint }[]; currency: string; nameOf: (id: string) => string }) {
  const c = useColors();
  const max = rows[0]?.share ?? 0n;
  return (
    <Card padded style={styles.groupList}>
      {rows.slice(0, 6).map(r => {
        const w = max === 0n ? 0 : Number((r.share * 1000n) / max) / 10;
        return (
          <View key={r.groupId} style={styles.groupRow} accessible accessibilityLabel={`${nameOf(r.groupId)}: ${formatMoney(r.share, currency)}`}>
            <View style={styles.groupHead}>
              <Text style={[type.callout, styles.flex, { color: c.textPrimary, fontFamily: fonts.medium }]} numberOfLines={1}>
                {nameOf(r.groupId)}
              </Text>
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
  const { userId } = useAuth();
  const [range, setRange] = useState<Range>('6');
  const [currency, setCurrency] = useState<string | null>(null);
  // Always fetch a full year so switching ranges is instant and works offline.
  const since = rangeStart(12);
  const res = useResource(`insights:${since}`, () => fetchInsightExpenses(since));
  const groupsRes = useResource('groups', fetchGroups);

  const rows = useMemo(() => res.data ?? [], [res.data]);
  const currencies = useMemo(() => currenciesOf(rows), [rows]);
  const cur = currency && currencies.includes(currency) ? currency : currencies[0];
  const s = useMemo(() => (cur && userId ? summarize(rows, userId, cur, Number(range)) : null), [rows, userId, cur, range]);
  const names = useMemo(() => new Map((groupsRes.data ?? []).map(g => [g.id, g.name])), [groupsRes.data]);
  const nameOf = (id: string) => names.get(id) ?? 'Group';

  if (res.loading && !res.data) {
    return <Loading label="Loading insights" />;
  }
  if (res.error && !res.data) {
    return <ErrorState message={res.error.userMessage} onRetry={res.refresh} />;
  }

  const diff = s ? s.paid - s.share : 0n;

  return (
    <TabScreen title="Insights" refreshControl={<RefreshControl refreshing={res.refreshing} onRefresh={res.refresh} tintColor={c.link} />}>
      {res.error ? <Banner icon="offline" text={`${res.error.userMessage} Showing saved data.`} /> : null}
      {!s || s.count === 0 ? (
        <>
          {cur ? <Chips label="Time range" value={range} options={RANGES} onChange={setRange} /> : null}
          <EmptyState
            icon="chart"
            title="No spending to show yet"
            body="Once expenses you're part of are added to a group, you'll see your share by month and by group here."
          />
        </>
      ) : (
        <>
          <View style={styles.filters}>
            <Chips label="Time range" value={range} options={RANGES} onChange={setRange} />
            {currencies.length > 1 ? (
              <Chips label="Currency" value={cur!} options={currencies.map(x => ({ value: x, label: x }))} onChange={setCurrency} />
            ) : null}
          </View>

          <View style={styles.stats}>
            <Stat label="Your share" value={formatMoney(s.share, cur!)} note={`${s.count} ${s.count === 1 ? 'expense' : 'expenses'}`} />
            <Stat
              label="You paid"
              value={formatMoney(s.paid, cur!)}
              note={diff > 0n ? `${formatMoney(diff, cur!)} more than your share` : diff < 0n ? `${formatMoney(-diff, cur!)} less than your share` : 'Exactly your share'}
            />
          </View>

          <View>
            <SectionHeader title="Your share by month" />
            <MonthlyBars key={`${range}-${cur}`} months={s.months} currency={cur!} />
          </View>

          {s.groups.length ? (
            <View>
              <SectionHeader title="By group" />
              <GroupBars rows={s.groups} currency={cur!} nameOf={nameOf} />
            </View>
          ) : null}

          <Text style={[type.footnote, { color: c.textSecondary }]}>
            Your share is what you owe for each expense, whoever paid. Deleted expenses aren't counted, and amounts in different currencies are never combined.
          </Text>
        </>
      )}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  filters: { gap: space.sm },
  stats: { flexDirection: 'row', gap: space.md },
  stat: { flex: 1, gap: 2 },
  chart: { flexDirection: 'row', height: 160, marginTop: space.lg, alignItems: 'flex-end', gap: space.xs },
  baseline: { position: 'absolute', left: 0, right: 0, bottom: 22, height: StyleSheet.hairlineWidth },
  barSlot: { flex: 1, height: '100%', alignItems: 'center', gap: space.xs },
  barTrack: { flex: 1, width: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '70%', maxWidth: 28, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  barLabel: { fontSize: 11, lineHeight: 14 },
  groupList: { gap: space.lg },
  groupRow: { gap: space.xs + 2 },
  groupHead: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
  hTrack: { height: 8, borderRadius: radius.full, overflow: 'hidden' },
  hBar: { height: 8, borderRadius: radius.full },
});
