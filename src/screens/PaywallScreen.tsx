// ESplit Premium plans. Prices are the store's own, localized for the buyer's
// country; savings are only shown when computed from those real prices.
// Access is granted only after the server confirms the purchase with RevenueCat.
import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { fetchGroupBundle } from '../data/api';
import { assignGroupPremium } from '../data/premium';
import { buy, getPlans, Plan, restore, yearlySaving } from '../data/purchases';
import { FEATURES, Feature } from '../domain/entitlements';
import { AppError, toAppError } from '../domain/errors';
import type { ScreenProps } from '../navigation/types';
import { useAuth } from '../state/auth';
import { track, usePremium } from '../state/premium';
import { invalidate } from '../state/invalidate';
import { Banner, Button, Card, GradientCard, Loading, Screen, Segmented } from '../ui/components';
import { Icon } from '../ui/Icon';
import { FEATURE_COPY } from '../ui/Premium';
import { useToast } from '../ui/Toast';
import { haptic } from '../ui/haptics';
import { fonts, radius, space, type, useColors } from '../theme';
import { t, tk } from '../i18n';

type Kind = 'individual' | 'group';

const FREE_ALWAYS = [
  tk('Groups, invites and members'),
  tk('Equal and exact splits'),
  tk('Balances and suggested payments'),
  tk('Recording payments'),
  tk('Every currency'),
  tk('Offline expenses'),
  tk('Light and dark mode'),
  tk('{count} receipt photos a month'),
];

export function PaywallScreen({ navigation, route }: ScreenProps<'Paywall'>) {
  const c = useColors();
  const toast = useToast();
  const { feature, groupId } = route.params ?? {};
  const premium = usePremium();
  const [kind, setKind] = useState<Kind>(route.params?.plan ?? 'individual');
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [loadError, setLoadError] = useState<AppError | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const { userId } = useAuth();
  // Only an admin may put Group Premium on a group: don't sell it here to anyone else.
  const [notAdmin, setNotAdmin] = useState(false);
  useEffect(() => {
    if (!groupId || !userId) {
      return;
    }
    let live = true;
    fetchGroupBundle(groupId)
      .then(b => live && setNotAdmin(!b.members.some(m => m.user_id === userId && m.status === 'active' && m.role === 'admin')))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [groupId, userId]);
  // Already subscribed to Individual Premium: a second purchase would only be refused by the store.
  const owned = kind === 'individual' && premium.source === 'subscription';
  const blocked = (kind === 'group' && notAdmin) || owned;

  useEffect(() => {
    track('paywall_viewed', { feature: feature ?? 'none', plan: kind, has_group: !!groupId });
    if (kind === 'group') {
      track('group_premium_viewed', { source: 'paywall' });
    }
    // Only on open and when switching plan kinds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  useEffect(() => {
    let live = true;
    getPlans()
      .then(p => live && setPlans(p))
      .catch(e => live && setLoadError(toAppError(e)));
    return () => {
      live = false;
    };
  }, []);

  const shown = useMemo(() => (plans ?? []).filter(p => p.entitlement === kind)
    .sort((a, b) => (a.period === 'yearly' ? -1 : 1) - (b.period === 'yearly' ? -1 : 1)), [plans, kind]);
  const monthly = shown.find(p => p.period === 'monthly');
  const yearly = shown.find(p => p.period === 'yearly');
  const saving = yearlySaving(monthly, yearly);
  const selected = shown.find(p => p.id === picked) ?? yearly ?? monthly ?? null;

  const onBuy = async () => {
    if (!selected || blocked) {
      return;
    }
    setBusy('buy');
    setMessage(null);
    track('subscription_purchase_started', { plan: selected.entitlement, period: selected.period });
    try {
      await buy(selected);
      const granted = await premium.confirmPurchase(selected.entitlement);
      if (!granted) {
        // Paid in the store, but the server hasn't confirmed yet (store delay).
        setMessage({ text: t('Payment received. Premium will switch on in a moment; pull to refresh if it doesn\'t.'), tone: 'info' });
        return;
      }
      track('subscription_purchase_completed', { plan: selected.entitlement, period: selected.period });
      haptic.success();
      if (selected.entitlement === 'group' && groupId) {
        try {
          await assignGroupPremium(groupId);
          track('group_premium_assigned', { source: 'purchase' });
          invalidate(`group:${groupId}`);
          invalidate('premium');
          toast(t('Group Premium is on for this group.'));
        } catch (e) {
          toast(toAppError(e).userMessage);
        }
      } else {
        toast(selected.entitlement === 'group' ? t('Group Premium is ready. Add it to a group from its settings.') : t('Welcome to ESplit Premium.'));
      }
      navigation.goBack();
    } catch (e) {
      const err = toAppError(e);
      if (err.code === 'PURCHASE_CANCELLED') {
        track('subscription_purchase_cancelled', { plan: selected.entitlement });
        setMessage({ text: err.userMessage, tone: 'info' });
      } else {
        track('subscription_purchase_failed', { plan: selected.entitlement, code: err.code });
        setMessage({ text: err.userMessage, tone: err.code === 'PURCHASE_PENDING' ? 'info' : 'error' });
      }
    } finally {
      setBusy(null);
    }
  };

  const onRestore = async () => {
    setBusy('restore');
    setMessage(null);
    try {
      await restore();
      const granted = await premium.confirmPurchase(null);
      track('subscription_restored', { found: granted });
      setMessage(granted
        ? { text: t('Purchases restored.'), tone: 'info' }
        : { text: t('No active subscription was found for this store account.'), tone: 'info' });
    } catch (e) {
      setMessage({ text: toAppError(e).userMessage, tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const store = Platform.OS === 'ios' ? 'App Store' : 'Google Play';
  const lockedCopy = feature ? FEATURE_COPY[feature] : null;
  const personal = (Object.keys(FEATURES) as Feature[]).filter(f => FEATURES[f] === 'personal');
  const groupFeatures = (Object.keys(FEATURES) as Feature[]).filter(f => FEATURES[f] === 'group');

  return (
    <Screen>
      <GradientCard>
        <Text style={[type.caption, { color: c.heroAccent, fontFamily: fonts.semibold }]}>{t('ESplit Premium')}</Text>
        <Text style={[type.largeTitle, styles.heroTitle, { color: c.onHero }]}>{t('See the whole picture.')}</Text>
        <Text style={[type.callout, { color: c.onHeroSecondary }]}>
          {premium.trialDaysLeft > 0
            ? t('Your free trial has {count} days left. Splitting and settling up stay free, always.', { count: premium.trialDaysLeft })
            : t('Splitting, balances and settling up stay free, always. Premium adds history, insights and reports.')}
        </Text>
      </GradientCard>

      {lockedCopy ? (
        <Card padded>
          <View style={styles.lockRow}>
            <Icon name={lockedCopy.icon} color={c.accent} size={22} />
            <View style={styles.flex}>
              <Text style={[type.headline, { color: c.textPrimary }]}>{t(lockedCopy.title)}</Text>
              <Text style={[type.footnote, { color: c.textSecondary }]}>{t(lockedCopy.body)}</Text>
            </View>
          </View>
        </Card>
      ) : null}

      <Segmented<Kind>
        value={kind}
        onChange={k => {
          setKind(k);
          setPicked(null);
          setMessage(null);
        }}
        label={t('Plan type')}
        options={[{ value: 'individual', label: t('For me'), icon: 'person' }, { value: 'group', label: t('For a group'), icon: 'users' }]}
      />
      <Text style={[type.footnote, { color: c.textSecondary }]}>
        {kind === 'individual'
          ? t('Individual Premium is for your account, in every group you are in.')
          : groupId
            ? t('Group Premium is paid by one admin and unlocks group features for everyone in this group. Nobody else pays.')
            : t('Group Premium is paid by one admin and unlocks group features for everyone in one group. Nobody else pays.')}
      </Text>

      {!plans && !loadError ? <Loading label={t('Loading plans')} /> : null}
      {loadError ? (
        <Banner icon="alert" tone="error" text={loadError.code === 'PURCHASES_UNAVAILABLE'
          ? t("Plans can't be shown right now. Check your connection and that you're signed in to {store}.", { store })
          : loadError.userMessage} />
      ) : null}
      {plans && shown.length === 0 && !loadError ? (
        <Banner icon="alert" text={t('This plan is not available in your country or store yet.')} />
      ) : null}

      <View style={styles.plans} accessibilityRole="radiogroup">
        {shown.map(p => {
          const on = selected?.id === p.id;
          const best = p.period === 'yearly' && shown.length > 1;
          return (
            <Pressable
              key={p.id}
              onPress={() => setPicked(p.id)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${p.period === 'yearly' ? t('Yearly') : t('Monthly')}, ${p.price}`}
              style={[styles.plan, { backgroundColor: c.surface, borderColor: on ? c.accent : c.border, borderWidth: on ? 2 : 1 }]}>
              <View style={styles.flex}>
                <View style={styles.planHead}>
                  <Text style={[type.headline, { color: c.textPrimary }]}>{p.period === 'yearly' ? t('Yearly') : t('Monthly')}</Text>
                  {best ? (
                    <View style={[styles.pill, { backgroundColor: c.accent }]}>
                      <Text style={[type.caption, { color: c.onPrimary }]}>{saving ? t('Save {pct}%', { pct: saving }) : t('Recommended')}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[type.footnote, { color: c.textSecondary }]}>
                  {p.period === 'yearly'
                    ? p.pricePerMonth ? t('{price} per year · about {monthly} a month', { price: p.price, monthly: p.pricePerMonth }) : t('{price} per year', { price: p.price })
                    : kind === 'group' ? t('{price} per month, per group', { price: p.price }) : t('{price} per month', { price: p.price })}
                </Text>
                {p.introPrice ? <Text style={[type.footnote, { color: c.success }]}>{t('Intro offer: {price}', { price: p.introPrice })}</Text> : null}
              </View>
              <Icon name={on ? 'check' : 'chevron'} color={on ? c.accent : c.border} size={20} />
            </Pressable>
          );
        })}
      </View>

      {owned ? <Banner icon="check" text={t('You already have Individual Premium. Manage it in Settings → ESplit Premium.')} /> : null}
      {kind === 'group' && notAdmin ? <Banner icon="alert" text={t('Only an admin of this group can add Group Premium to it. Ask an admin, or choose For me.')} /> : null}
      {message ? <Banner icon={message.tone === 'error' ? 'alert' : 'check'} tone={message.tone} text={message.text} /> : null}

      <Button
        label={selected ? t('Subscribe · {price}', { price: selected.price }) : t('Subscribe')}
        onPress={onBuy}
        busy={busy === 'buy'}
        disabled={!selected || busy !== null || blocked}
        accessibilityHint={t('Opens the {store} payment sheet', { store })}
      />
      <Button label={t('Restore purchases')} kind="secondary" onPress={onRestore} busy={busy === 'restore'} disabled={busy !== null} />

      <Card padded>
        <Text style={[type.headline, { color: c.textPrimary, marginBottom: space.sm }]}>{t("What's included")}</Text>
        <Compare title={t('Always free')} items={FREE_ALWAYS.map(s => t(s, { count: premium.ent?.limits.free_receipts_per_month ?? 10 }))} tone="free" />
        <Compare title={t('Individual Premium')} items={personal.concat(groupFeatures).map(f => t(FEATURE_COPY[f].title))} tone="premium" />
        <Compare title={t('Group Premium (for everyone in the group)')} items={groupFeatures.map(f => t(FEATURE_COPY[f].title))} tone="premium" />
      </Card>

      <Text style={[type.footnote, styles.legal, { color: c.textSecondary }]}>
        {t('Subscriptions renew automatically until cancelled. Cancel at least 24 hours before renewal in your {store} account settings. Prices include any taxes the store applies in your country.', { store })}
      </Text>
      <View style={styles.links}>
        <Pressable accessibilityRole="link" hitSlop={10} onPress={() => navigation.navigate('Legal', { doc: 'terms' })}>
          <Text style={[type.label, { color: c.link }]}>{t('Terms of Service')}</Text>
        </Pressable>
        <Pressable accessibilityRole="link" hitSlop={10} onPress={() => navigation.navigate('Legal', { doc: 'privacy' })}>
          <Text style={[type.label, { color: c.link }]}>{t('Privacy Policy')}</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

function Compare({ title, items, tone }: { title: string; items: string[]; tone: 'free' | 'premium' }) {
  const c = useColors();
  return (
    <View style={styles.compare}>
      <Text style={[type.label, { color: tone === 'premium' ? c.accent : c.textPrimary }]}>{title}</Text>
      {items.map(item => (
        <View key={item} style={styles.compareRow}>
          <Icon name="check" color={tone === 'premium' ? c.accent : c.success} size={16} />
          <Text style={[type.footnote, styles.flex, { color: c.textPrimary }]}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  heroTitle: { marginTop: space.xs, marginBottom: space.sm },
  lockRow: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  plans: { gap: space.sm },
  plan: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.lg },
  planHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  pill: { borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: 2 },
  compare: { gap: space.xs, marginTop: space.md },
  compareRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  legal: { textAlign: 'center' },
  links: { flexDirection: 'row', justifyContent: 'center', gap: space.xl, marginBottom: space.xl },
});
