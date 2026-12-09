// Group insights (Group Premium for this group, or the reader's own Premium):
// what the whole group spent, month by month, by category and by who paid.
// Each currency is shown on its own; amounts in different currencies are never
// added together. The server returns older expenses only when the plan allows.
import React, { useMemo, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { fetchGroupInsightExpenses } from '../data/api';
import { analyzeGroup, groupCurrencies, InsightInput, rangeStart } from '../domain/insights';
import { categoryOf } from '../domain/categories';
import { formatMoney } from '../domain/money';
import type { AppError } from '../domain/errors';
import type { ScreenProps } from '../navigation/types';
import { usePremium } from '../state/premium';
import { useResource } from '../state/useResource';
import { Banner, Card, Chips, EmptyState, ErrorState, Loading, Row, Screen, SectionHeader } from '../ui/components';
import { Enter } from '../ui/Motion';
import { PremiumLock } from '../ui/Premium';
import { fonts, space, tabular, type, useColors } from '../theme';
import { formatDay, nameMap, useGroup } from './groupData';
import { MonthlyBars, ShareBars } from './InsightsScreen';
import { t, tk, tn } from '../i18n';

type Range = '3' | '6' | '12';
const RANGES: { value: Range; label: string }[] = [
  { value: '3', label: tk('3 months') },
  { value: '6', label: tk('6 months') },
  { value: '12', label: tk('12 months') },
];

export function GroupInsightsScreen(props: ScreenProps<'GroupInsights'>) {
  const { groupId } = props.route.params;
  const premium = usePremium();
  if (!premium.can('insights_group', groupId)) {
    return (
      <Screen>
        <PremiumLock feature="insights_group" groupId={groupId} />
      </Screen>
    );
  }
  return <GroupInsights {...props} />;
}

function GroupInsights({ navigation, route }: ScreenProps<'GroupInsights'>) {
  const { groupId } = route.params;
  const group = useGroup(groupId);
  const since = rangeStart(12);
  const res = useResource(`group:${groupId}:insights:${since}`, () => fetchGroupInsightExpenses(groupId, since));
  const nameOf = useMemo(() => nameMap(group.data?.members ?? []), [group.data?.members]);

  if (res.loading && !res.data) {
    return <Loading label={t('Loading insights')} />;
  }
  if (res.error && !res.data) {
    return <ErrorState message={res.error.userMessage} onRetry={res.refresh} />;
  }
  return (
    <GroupInsightsView
      rows={res.data ?? []}
      groupId={groupId}
      baseCurrency={group.data?.group.base_currency ?? null}
      nameOf={nameOf}
      error={res.error}
      refreshing={res.refreshing}
      onRefresh={res.refresh}
      onOpenExpense={id => navigation.navigate('Expense', { groupId, expenseId: id })}
    />
  );
}

type ViewProps = {
  rows: InsightInput[];
  groupId: string;
  baseCurrency: string | null;
  nameOf: (userId: string) => string;
  error?: AppError | null;
  refreshing?: boolean;
  onRefresh?: () => void;
  onOpenExpense: (expenseId: string) => void;
};

/** The screen's content for already-loaded expenses (also used by previews). */
export function GroupInsightsView({ rows, groupId, baseCurrency, nameOf, error, refreshing = false, onRefresh, onOpenExpense }: ViewProps) {
  const c = useColors();
  const [range, setRange] = useState<Range>('6');
  const [picked, setPicked] = useState<string | null>(null);
  const months = Number(range);
  const currencies = useMemo(() => groupCurrencies(rows, groupId, months), [rows, groupId, months]);
  const has = (code: string | null): code is string => !!code && currencies.some(x => x.currency === code);
  const currency = has(picked) ? picked : has(baseCurrency) ? baseCurrency : currencies[0]?.currency ?? null;
  const s = useMemo(() => (currency ? analyzeGroup(rows, groupId, months, currency) : null), [rows, groupId, months, currency]);

  return (
    <Screen refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.link} /> : undefined}>
      {error ? <Banner icon="offline" text={`${error.userMessage} ${t('Showing saved data.')}`} /> : null}
      <Chips label={t('Time range')} value={range} options={RANGES.map(r => ({ ...r, label: t(r.label) }))} onChange={setRange} />
      {!s || s.count === 0 ? (
        <EmptyState icon="chart" title={t('No spending to show yet')} body={t('Expenses added to this group show up here.')} />
      ) : (
        <>
          {currencies.length > 1 ? (
            <Enter>
              <SectionHeader title={t('Spent in each currency')} />
              <Card padded style={styles.list}>
                {currencies.map(x => (
                  <View key={x.currency} style={styles.line}>
                    <Text style={[type.callout, styles.flex, { color: c.textPrimary }]}>{x.currency}</Text>
                    <Text style={[type.callout, tabular, { color: c.textPrimary, fontFamily: fonts.semibold }]}>{formatMoney(x.total, x.currency)}</Text>
                  </View>
                ))}
                <Text style={[type.footnote, { color: c.textSecondary }]}>
                  {t('Each currency is counted on its own. Pick one to see its breakdown.')}
                </Text>
              </Card>
              <View style={styles.picker}>
                <Chips label={t('Currency')} value={currency} options={currencies.map(x => ({ value: x.currency, label: x.currency }))} onChange={setPicked} />
              </View>
            </Enter>
          ) : null}

          <Enter index={1}>
            <Card padded>
              <Text style={[type.label, { color: c.textSecondary }]}>
                {currencies.length > 1 ? t('Group spent in {currency}', { currency: s.currency }) : t('Group spent')}
              </Text>
              <Text style={[type.largeTitle, tabular, { color: c.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit accessibilityLiveRegion="polite">
                {formatMoney(s.total, s.currency)}
              </Text>
              <Text style={[type.footnote, { color: c.textSecondary }]}>
                {tn(s.count, '{count} expense · about {amount} a month', '{count} expenses · about {amount} a month', { amount: formatMoney(s.monthlyAverage, s.currency) })}
              </Text>
            </Card>
          </Enter>

          <Enter index={2}>
            <SectionHeader title={t('Month by month')} />
            <MonthlyBars key={`${range}-${s.currency}`} months={s.months} currency={s.currency} average={s.monthlyAverage} />
          </Enter>

          {s.categories.some(k => k.category !== 'other') ? (
            <Enter index={3}>
              <SectionHeader title={t('By category')} />
              <ShareBars
                rows={s.categories.map(k => ({ key: k.category, label: t(categoryOf(k.category).label), icon: categoryOf(k.category).icon, share: k.share }))}
                total={s.total}
                currency={s.currency}
              />
            </Enter>
          ) : null}

          <Enter index={4}>
            <SectionHeader title={t('Who paid')} />
            <ShareBars rows={s.payers.map(p => ({ key: p.userId, label: nameOf(p.userId), share: p.share }))} total={s.total} currency={s.currency} />
          </Enter>

          <Enter index={5}>
            <SectionHeader title={t('Biggest expenses')} />
            <Card>
              {s.top.map(x => (
                <Row
                  key={x.id}
                  title={x.title}
                  subtitle={formatDay(x.date)}
                  right={<Text style={[type.callout, tabular, { color: c.textPrimary, fontFamily: fonts.semibold }]}>{formatMoney(x.amount, x.currency)}</Text>}
                  onPress={() => onOpenExpense(x.id)}
                  chevron
                />
              ))}
            </Card>
          </Enter>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: space.sm },
  picker: { marginTop: space.md },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
});
