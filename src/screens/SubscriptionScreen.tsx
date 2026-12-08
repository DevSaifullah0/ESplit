// Your plan: what it is, when it renews or ends, what it includes, and the
// store's own controls for cancelling or changing it.
import React, { useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { fetchGroups } from '../data/api';
import { openManageSubscriptions, restore } from '../data/purchases';
import { currentSubscription, FEATURES, Feature, subscriptionLive, SubscriptionInfo } from '../domain/entitlements';
import { toAppError } from '../domain/errors';
import type { ScreenProps } from '../navigation/types';
import { track, usePremium } from '../state/premium';
import { useResource } from '../state/useResource';
import { Banner, Button, Card, Loading, Row, Screen, Section } from '../ui/components';
import { Icon } from '../ui/Icon';
import { FEATURE_COPY, PremiumBadge } from '../ui/Premium';
import { formatDay } from './groupData';
import { space, type, useColors } from '../theme';
import { t } from '../i18n';

function statusLine(s: SubscriptionInfo, now: number): string {
  const day = s.expires_at ? formatDay(s.expires_at.slice(0, 10)) : '';
  if (!subscriptionLive(s, now)) {
    return s.status === 'refunded' ? t('Refunded') : day ? t('Ended on {date}', { date: day }) : t('Not active');
  }
  if (s.status === 'grace_period' || s.status === 'billing_issue') {
    return t("There's a problem with your payment. Update it in the store to keep Premium.");
  }
  if (!s.expires_at) {
    return t('Active');
  }
  return s.will_renew ? t('Renews on {date}', { date: day }) : t('Ends on {date}. It will not renew.', { date: day });
}

export function SubscriptionScreen({ navigation }: ScreenProps<'Subscription'>) {
  const c = useColors();
  const premium = usePremium();
  const groups = useResource('groups', fetchGroups);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const now = Date.now();
  const ent = premium.ent;
  const individual = currentSubscription(ent, 'individual', now);
  const group = currentSubscription(ent, 'group', now);
  const groupName = (id: string | null) => (id ? groups.data?.find(g => g.id === id)?.name ?? null : null);

  if (premium.loading && !ent) {
    return <Loading />;
  }

  const plan = premium.source === 'subscription' ? t('Individual Premium')
    : premium.source === 'trial' ? t('Premium trial')
    : group && subscriptionLive(group, now) ? t('Group Premium')
    : t('Free');

  const onRestore = async () => {
    setBusy(true);
    setNote(null);
    try {
      await restore();
      const found = await premium.confirmPurchase(null);
      track('subscription_restored', { found });
      setNote({ text: found ? t('Purchases restored.') : t('No active subscription was found for this store account.'), tone: 'info' });
    } catch (e) {
      setNote({ text: toAppError(e).userMessage, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const features = (Object.keys(FEATURES) as Feature[]);
  const hasPaid = !!(individual && subscriptionLive(individual, now)) || !!(group && subscriptionLive(group, now));

  return (
    <Screen refreshControl={<RefreshControl refreshing={false} onRefresh={premium.refresh} />}>
      <Card padded>
        <View style={styles.head}>
          <Text style={[type.title2, styles.flex, { color: c.textPrimary }]}>{plan}</Text>
          {premium.source ? <PremiumBadge /> : null}
        </View>
        {premium.source === 'trial' ? (
          <Text style={[type.callout, { color: c.textSecondary }]}>
            {t('Your free trial ends in {count} days. Nothing is charged; afterwards you keep everything free and can choose a plan.', { count: premium.trialDaysLeft })}
          </Text>
        ) : null}
        {!premium.source && !hasPaid ? (
          <Text style={[type.callout, { color: c.textSecondary }]}>
            {t('Splitting, balances and settling up are free. Premium adds full history, longer insights and reports.')}
          </Text>
        ) : null}
        {individual ? (
          <View style={styles.sub}>
            <Text style={[type.label, { color: c.textPrimary }]}>
              {t('Individual Premium')} · {individual.billing_period === 'yearly' ? t('Yearly') : t('Monthly')}
            </Text>
            <Text style={[type.footnote, { color: c.textSecondary }]}>{statusLine(individual, now)}</Text>
          </View>
        ) : null}
        {group ? (
          <View style={styles.sub}>
            <Text style={[type.label, { color: c.textPrimary }]}>{t('Group Premium')} · {t('Monthly')}</Text>
            <Text style={[type.footnote, { color: c.textSecondary }]}>{statusLine(group, now)}</Text>
            <Text style={[type.footnote, { color: c.textSecondary }]}>
              {groupName(group.assigned_group_id)
                ? t('On "{group}". Move it from another group\'s settings.', { group: groupName(group.assigned_group_id)! })
                : t("Not on a group yet. Open a group you admin, then Group settings → Group Premium.")}
            </Text>
          </View>
        ) : null}
        {ent && ent.premium_groups.length > 0 ? (
          <Text style={[type.footnote, styles.sub, { color: c.textSecondary }]}>
            {t('Group Premium from another member: {groups}', {
              groups: ent.premium_groups.map(id => groupName(id)).filter(Boolean).join(', ') || '…',
            })}
          </Text>
        ) : null}
      </Card>

      {note ? <Banner icon={note.tone === 'error' ? 'alert' : 'check'} tone={note.tone} text={note.text} /> : null}

      {premium.source !== 'subscription' ? (
        <Button label={t('See Premium plans')} icon="lock" onPress={() => navigation.navigate('Paywall', {})} />
      ) : null}

      <Section title={t('Your features')}>
        {features.map(f => {
          const on = premium.can(f);
          return (
            <Row
              key={f}
              title={t(FEATURE_COPY[f].title)}
              subtitle={on ? undefined : FEATURES[f] === 'group' ? t('Premium, or in groups with Group Premium') : t('Premium')}
              left={<Icon name={FEATURE_COPY[f].icon} color={on ? c.accent : c.textSecondary} size={22} />}
              right={<Icon name={on ? 'check' : 'lock'} color={on ? c.success : c.textSecondary} size={18} />}
              accessibilityLabel={`${t(FEATURE_COPY[f].title)}, ${on ? t('Included') : t('Not included')}`}
            />
          );
        })}
        {ent ? (
          <Row
            title={t('Receipt photos this month')}
            left={<Icon name="receipt" color={c.link} size={22} />}
            right={<Text style={[type.callout, { color: c.textSecondary }]}>
              {t('{used} of {limit}', {
                used: ent.receipts_this_month,
                limit: premium.source ? ent.limits.premium_receipts_per_month : ent.limits.free_receipts_per_month,
              })}
            </Text>}
          />
        ) : null}
      </Section>

      <Section title={t('Billing')} footer={t('Cancelling, changing plans and payment methods are handled by the store. Cancelling keeps Premium until the end of the period you paid for, and your data is never deleted.')}>
        <Row title={t('Manage subscription')} left={<Icon name="settings" color={c.link} size={22} />} onPress={() => openManageSubscriptions().catch(() => {})} chevron />
        <Row title={t('Restore purchases')} left={<Icon name="retry" color={c.link} size={22} />} onPress={busy ? undefined : onRestore} chevron />
        <Row title={t('Terms of Service')} left={<Icon name="list" color={c.link} size={22} />} onPress={() => navigation.navigate('Legal', { doc: 'terms' })} chevron />
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm },
  sub: { marginTop: space.md, gap: space.xxs },
});
