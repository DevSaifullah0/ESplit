// Premium building blocks: what each paid feature is called and does, a lock
// card shown in place of a paid feature, and a small "Premium" badge.
import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { PREMIUM_ENABLED } from '../config/premium';
import type { Feature } from '../domain/entitlements';
import type { RootStackParamList } from '../navigation/types';
import { track, usePremium } from '../state/premium';
import { radius, space, type, useColors } from '../theme';
import { t, tk } from '../i18n';
import { Button, Card } from './components';
import { Icon, IconName } from './Icon';

export const FEATURE_COPY: Record<Feature, { icon: IconName; title: string; body: string }> = {
  insights_extended: {
    icon: 'chart',
    title: tk('6- and 12-month insights'),
    body: tk('See where your money went over the last half year or full year, month by month and by category.'),
  },
  export_personal: {
    icon: 'share',
    title: tk('Export your expenses'),
    body: tk('Download your share of every expense as CSV for spreadsheets or as a PDF report.'),
  },
  history_unlimited: {
    icon: 'clock',
    title: tk('Full expense history'),
    body: tk('Browse every expense ever added, not just the last few months. Balances always include everything.'),
  },
  export_group: {
    icon: 'list',
    title: tk('Group reports'),
    body: tk("Export a group's expenses, payments and balances as CSV or PDF."),
  },
  receipts_plus: {
    icon: 'receipt',
    title: tk('More receipt photos'),
    body: tk('Attach many more receipt photos each month.'),
  },
  insights_group: {
    icon: 'chart',
    title: tk('Group insights'),
    body: tk("See what the whole group spent over 3, 6 or 12 months: month by month, by category and by who paid."),
  },
};

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** Opens the paywall for a feature (and group, for group features). */
export function useOpenPaywall() {
  const nav = useNavigation<Nav>();
  return (feature?: Feature, groupId?: string, plan?: 'individual' | 'group') => {
    if (!PREMIUM_ENABLED) {
      return;
    }
    track('upgrade_clicked', { feature: feature ?? 'none', plan: plan ?? 'any' });
    nav.navigate('Paywall', { feature, groupId, plan });
  };
}

export function PremiumBadge() {
  const c = useColors();
  return (
    <View style={[styles.badge, { borderColor: c.accent }]} accessibilityLabel={t('Premium')}>
      <Text style={[type.caption, { color: c.accent }]}>{t('Premium')}</Text>
    </View>
  );
}

/**
 * Shown where a paid feature would be. Says what the feature does and why it
 * needs Premium, with one clear way to upgrade. Never blocks free features.
 */
export function PremiumLock({ feature, groupId, compact }: { feature: Feature; groupId?: string; compact?: boolean }) {
  const c = useColors();
  const open = useOpenPaywall();
  const { trialDaysLeft } = usePremium();
  const copy = FEATURE_COPY[feature];
  useEffect(() => {
    track('premium_feature_locked', { feature });
  }, [feature]);
  return (
    <Card padded>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: c.surfaceMuted }]}>
          <Icon name={copy.icon} color={c.accent} size={20} />
        </View>
        <View style={styles.flex}>
          <Text style={[type.headline, { color: c.textPrimary }]}>{t(copy.title)}</Text>
          <PremiumBadge />
        </View>
      </View>
      {!compact ? <Text style={[type.callout, styles.body, { color: c.textSecondary }]}>{t(copy.body)}</Text> : null}
      <Text style={[type.footnote, styles.body, { color: c.textSecondary }]}>
        {trialDaysLeft > 0
          ? t('Included in your free trial.')
          : t('This is part of ESplit Premium. Splitting, balances and settling up stay free.')}
      </Text>
      <Button label={t('See Premium')} icon="lock" onPress={() => open(feature, groupId)} compact />
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: space.xs, alignItems: 'flex-start' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  icon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  body: { marginTop: space.sm, marginBottom: space.md },
  badge: { borderWidth: 1, borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: 1 },
});
