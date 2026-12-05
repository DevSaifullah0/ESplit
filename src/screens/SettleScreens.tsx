import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { reverseSettlement } from '../data/api';
import { currencySymbol, getCurrency } from '../domain/currencies';
import { toAppError } from '../domain/errors';
import { amountProblem, formatMoney, minorToInput, parseAmount, toMinor } from '../domain/money';
import { applySettlement, suggestTransfers } from '../domain/settle';
import type { ScreenProps } from '../navigation/types';
import { useAuth } from '../state/auth';
import { uuid } from '../state/ids';
import { invalidate } from '../state/invalidate';
import { approx, useFx, useRateNote } from '../state/fx';
import { useSync } from '../state/sync';
import {
  Amount, Approx, Banner, Body, Button, describeNet, EmptyState, ErrorState, Loading, Avatar, Row, Screen, Section, Tag, TextField, toneColor,
} from '../ui/components';
import { haptic } from '../ui/haptics';
import { Icon } from '../ui/Icon';
import { Enter } from '../ui/Motion';
import { Tappable } from '../ui/Tappable';
import { useToast } from '../ui/Toast';
import { fonts, minTouch, space, tabular, type, useColors } from '../theme';
import { activeMembers, formatDay, nameMap, useGroup } from './groupData';
import { showDialog } from '../ui/Dialog';
import { t } from '../i18n';

export function SettleUpScreen({ navigation, route }: ScreenProps<'SettleUp'>) {
  const { groupId } = route.params;
  const c = useColors();
  const { userId } = useAuth();
  const { enqueue, online } = useSync();
  const toast = useToast();
  const inFlight = useRef(false);
  const { data, loading, error, refresh } = useGroup(groupId);
  const [from, setFrom] = useState<string | null>(route.params.from ?? null);
  const [to, setTo] = useState<string | null>(route.params.to ?? null);
  const [amountText, setAmountText] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const currency = data?.group.base_currency ?? 'USD';
  const exponent = getCurrency(currency).exponent;
  const nets = useMemo(
    () =>
      (data?.balances ?? [])
        .filter(b => b.currency === currency)
        .map(b => ({ user_id: b.user_id, net_minor: toMinor(b.net_minor) })),
    [data, currency],
  );
  const suggestions = useMemo(() => suggestTransfers(nets), [nets]);
  const fx = useFx();
  const rateNote = useRateNote(currency);

  useEffect(() => {
    if (route.params.amount) {
      setAmountText(route.params.amount);
    }
  }, [route.params.amount]);

  if (loading && !data) {
    return <Loading label={t('Loading balances')} />;
  }
  if (!data) {
    return <ErrorState message={error?.userMessage ?? t('This group could not be loaded.')} onRetry={refresh} secondaryLabel={t('Go back')} onSecondary={() => navigation.goBack()} />;
  }
  const nameOf = nameMap(data.members);
  const members = activeMembers(data.members);
  if (data.group.archived_at) {
    return <ErrorState title={t('Group archived')} message={t('This group is read-only.')} secondaryLabel={t('Go back')} onSecondary={() => navigation.goBack()} />;
  }
  if (members.length < 2) {
    return (
      <Screen>
        <EmptyState icon="users" title={t('Nobody to settle with yet')} body={t('Invite someone first.')}>
          <Button label={t('Invite members')} icon="users" onPress={() => navigation.replace('Members', { groupId })} />
        </EmptyState>
      </Screen>
    );
  }
  const you = (id: string) => (id === userId ? ` (${t('you')})` : '');
  const amount = parseAmount(amountText, exponent);
  const amountError = amountProblem(amountText, exponent);
  const valid = !!from && !!to && from !== to && !!amount && amount > 0n;
  const debt = from && to ? suggestions.find(s => s.from_user_id === from && s.to_user_id === to)?.amount_minor : undefined;
  const preview = valid ? applySettlement(nets, { from_user_id: from!, to_user_id: to!, amount_minor: amount! }) : null;

  const pick = (s: { from_user_id: string; to_user_id: string; amount_minor: bigint }) => {
    setFrom(s.from_user_id);
    setTo(s.to_user_id);
    setAmountText(minorToInput(s.amount_minor, exponent));
  };

  const choosePayer = (id: string) => {
    setFrom(id);
    if (to === id) {
      setTo(null); // can't pay yourself; make them pick the recipient again
    }
  };

  const save = async () => {
    if (!valid || inFlight.current) {
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setSaveError(null);
    try {
      await enqueue({
        operation: 'record_settlement',
        payload: {
          group_id: groupId,
          from_user_id: from!,
          to_user_id: to!,
          amount_minor: amount!.toString(),
          currency,
          settled_at: new Date().toISOString(),
        },
      });
      toast(online ? t('Payment saved on this phone. Syncing now.') : t("Payment saved on this phone. It syncs when you're back online."), 'pending');
      navigation.goBack();
    } catch (e) {
      setSaveError(toAppError(e).userMessage);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const confirmSave = () => {
    if (!valid) {
      return;
    }
    showDialog(
      t('Record this payment?'),
      `${t('{from} paid {to} {amount}.', { from: nameOf(from!) + you(from!), to: nameOf(to!) + you(to!), amount: formatMoney(amount!, currency) })}\n\n${t('This only updates balances in ESplit. No money is moved. It can be reversed later, and both entries stay in the history.')}`,
      [
        { text: t('Cancel'), style: 'cancel' },
        { text: t('Record payment'), onPress: save },
      ],
    );
  };

  return (
    <Screen>
      <Body secondary>{t("For cash or bank payments. ESplit doesn't move money.")}</Body>
      {saveError ? <Banner icon="alert" tone="error" text={saveError} /> : null}

      {suggestions.length ? (
        <Enter>
          <Section title={t('Suggested payments')} footer={rateNote ?? undefined}>
            {suggestions.map(s => (
              <Row
                key={`${s.from_user_id}-${s.to_user_id}`}
                title={t('{from} pays {to}', { from: nameOf(s.from_user_id) + you(s.from_user_id), to: nameOf(s.to_user_id) + you(s.to_user_id) })}
                left={<Avatar userId={s.from_user_id} name={nameOf(s.from_user_id)} />}
                right={
                  <View style={styles.amountCol}>
                    <Text style={[type.callout, tabular, { color: c.textPrimary, fontFamily: fonts.semibold }]}>{formatMoney(s.amount_minor, currency)}</Text>
                    <Approx minor={s.amount_minor} currency={currency} />
                  </View>
                }
                onPress={() => pick(s)}
                accessibilityHint={t('Fills in this payment below')}
              />
            ))}
          </Section>
        </Enter>
      ) : (
        <EmptyState settled title={t("Everyone's settled up")} body={t("There's nothing to pay right now. You can still record a payment below.")} />
      )}

      <PersonPicker title={t('Who paid?')} members={members} selected={from} onSelect={choosePayer} you={userId} />
      <PersonPicker title={t('Who received it?')} members={members.filter(m => m.user_id !== from)} selected={to} onSelect={setTo} you={userId} />
      <TextField
        label={t('Amount')}
        value={amountText}
        onChangeText={setAmountText}
        keyboardType={exponent === 0 ? 'number-pad' : 'decimal-pad'}
        suffix={currencySymbol(currency)}
        error={amountError}
        helper={
          debt !== undefined && amount && amount > debt
            ? t('More than the {amount} owed; the rest will be owed back.', { amount: formatMoney(debt, currency) })
            : (amount && approx(amount, currency, fx)) || undefined
        }
      />

      {preview ? (
        <Enter>
          <Section title={t('After this payment')}>
            {preview
              .filter(p => p.user_id === from || p.user_id === to)
              .map(p => {
                const d = describeNet(p.net_minor, currency, false);
                return (
                  <Row
                    key={p.user_id}
                    title={`${nameOf(p.user_id)}${you(p.user_id)}`}
                    left={<Avatar userId={p.user_id} name={nameOf(p.user_id)} />}
                    right={<Text style={[type.callout, tabular, { color: toneColor(c, d.tone), fontFamily: fonts.semibold }]}>{d.text}</Text>}
                  />
                );
              })}
          </Section>
        </Enter>
      ) : null}

      <Button label={t('Record payment')} disabled={!valid} busy={busy} onPress={confirmSave} />
      {!valid && !busy ? (
        <Text style={[type.footnote, { color: c.textSecondary, textAlign: 'center' }]} accessibilityLiveRegion="polite">
          {!from ? t('Choose who paid.') : !to ? t('Choose who received it.') : !amountText.trim() ? t('Enter the amount.') : t('Fix the amount.')}
        </Text>
      ) : null}
    </Screen>
  );
}

function PersonPicker({ title, members, selected, onSelect, you }: {
  title: string;
  members: { user_id: string; profile: { display_name: string; avatar_url?: string | null } | null }[];
  selected: string | null;
  onSelect: (id: string) => void;
  you: string | null;
}) {
  const c = useColors();
  return (
    <View style={{ gap: space.sm }}>
      <Text style={[type.footnote, { color: c.textSecondary, fontFamily: fonts.semibold }]} accessibilityRole="header">{title}</Text>
      <View style={styles.people} accessibilityRole="radiogroup">
        {members.map(m => {
          const on = selected === m.user_id;
          const name = `${m.profile?.display_name ?? t('Member')}${m.user_id === you ? ` (${t('you')})` : ''}`;
          return (
            <Tappable
              key={m.user_id}
              scaleTo={0.96}
              onPress={() => {
                if (!on) {
                  haptic.selection();
                }
                onSelect(m.user_id);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={name}
              style={[styles.person, { borderColor: on ? c.link : c.border, backgroundColor: on ? c.surface : 'transparent' }, on && { borderWidth: 2 }]}>
              <Avatar userId={m.user_id} name={m.profile?.display_name ?? '?'} size={28} photo={m.profile?.avatar_url} />
              <Text style={[type.callout, { color: c.textPrimary, fontFamily: on ? fonts.semibold : fonts.regular }]} numberOfLines={1}>{name}</Text>
            </Tappable>
          );
        })}
      </View>
    </View>
  );
}

export function SettlementsScreen({ route }: ScreenProps<'Settlements'>) {
  const { groupId } = route.params;
  const c = useColors();
  const { userId } = useAuth();
  const { items, online } = useSync();
  const toast = useToast();
  const { data, loading, error, refresh } = useGroup(groupId);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (loading && !data) {
    return <Loading label={t('Loading settlements')} />;
  }
  if (!data) {
    return <ErrorState message={error?.userMessage ?? t('This group could not be loaded.')} onRetry={refresh} />;
  }
  const nameOf = nameMap(data.members);
  const you = (id: string) => (id === userId ? ` (${t('you')})` : '');
  const reversedIds = new Set(data.settlements.map(s => s.reverses_settlement_id).filter(Boolean));
  const pending = items.filter(i => i.group_id === groupId && i.operation === 'record_settlement');
  const archived = !!data.group.archived_at;

  const reverse = (id: string, label: string) =>
    showDialog(
      t('Reverse this payment?'),
      `${label}\n\n${t('A reversing entry is added and both entries stay in the history.')}`,
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Reverse'),
          style: 'destructive',
          onPress: async () => {
            setBusyId(id);
            setActionError(null);
            try {
              await reverseSettlement(id, null, uuid());
              invalidate(`group:${groupId}`);
              invalidate('groups');
              invalidate('activity');
              toast(t('Payment reversed'));
            } catch (e) {
              setActionError(toAppError(e).userMessage);
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );

  if (!data.settlements.length && !pending.length) {
    return (
      <Screen>
        <EmptyState title={t('No payments recorded')} />
      </Screen>
    );
  }

  return (
    <Screen>
      {actionError ? <Banner icon="alert" tone="error" text={actionError} /> : null}
      <Section title={t('Recorded payments')} footer={t('Records only. ESplit never moves money.')}>
        {pending.map(i =>
          i.operation === 'record_settlement' ? (
            <Row
              key={i.id}
              title={t('{from} paid {to}', { from: nameOf(i.payload.from_user_id) + you(i.payload.from_user_id), to: nameOf(i.payload.to_user_id) + you(i.payload.to_user_id) })}
              subtitle={formatDay(i.payload.settled_at)}
              left={<Avatar userId={i.payload.from_user_id} name={nameOf(i.payload.from_user_id)} />}
              right={
                <View style={styles.amountCol}>
                  <Amount minor={toMinor(i.payload.amount_minor)} currency={i.payload.currency} />
                  {i.status === 'failed' ? <Tag label={t("Couldn't save")} tone="failed" /> : <Tag label={t('Waiting to sync')} tone="pending" />}
                </View>
              }
            />
          ) : null,
        )}
        {data.settlements.map((s, i) => {
          const isReversal = !!s.reverses_settlement_id;
          const isReversed = reversedIds.has(s.id);
          const label = t('{from} paid {to}', { from: nameOf(s.from_user_id) + you(s.from_user_id), to: nameOf(s.to_user_id) + you(s.to_user_id) });
          const canReverse = !isReversal && !isReversed && !archived && online;
          return (
            <Enter key={s.id} index={i}>
              <Row
                title={isReversal ? `Reversal: ${label}` : label}
                titleStyle={isReversed ? { textDecorationLine: 'line-through', opacity: 0.6 } : undefined}
                subtitle={`${formatDay(s.settled_at)}${s.reason ? ` · ${s.reason}` : ''} · ${t('recorded by {name}', { name: nameOf(s.created_by) })}`}
                left={<Avatar userId={s.from_user_id} name={nameOf(s.from_user_id)} departed={isReversed} />}
                right={
                  <View style={styles.amountCol}>
                    <Amount minor={toMinor(s.amount_minor)} currency={s.currency} struck={isReversed} />
                    {isReversed ? null : <Approx minor={toMinor(s.amount_minor)} currency={s.currency} />}
                    {isReversed ? <Tag label={t('Reversed')} tone="muted" /> : isReversal ? <Tag label={t('Correction')} tone="muted" /> : null}
                  </View>
                }
              />
              {canReverse ? (
                <Pressable
                  onPress={() => reverse(s.id, `${label}, ${formatMoney(toMinor(s.amount_minor), s.currency)}`)}
                  disabled={busyId === s.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Reverse: ${label}`}
                  style={styles.reverse}>
                  <Icon name="retry" color={c.danger} size={16} />
                  <Text style={[type.footnote, { color: c.danger, fontFamily: fonts.semibold }]}>{busyId === s.id ? t('Reversing…') : t('Reverse')}</Text>
                </Pressable>
              ) : null}
            </Enter>
          );
        })}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  people: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: 1,
    borderRadius: 999,
    paddingLeft: space.xs,
    paddingRight: space.md,
    minHeight: minTouch,
    maxWidth: '100%',
  },
  amountCol: { alignItems: 'flex-end', gap: space.xs, maxWidth: '50%' },
  reverse: { flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-end', paddingHorizontal: space.lg, minHeight: minTouch },
});
