import React, { useEffect, useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { receiptUrl, voidExpense } from '../data/api';
import { categoryOf } from '../domain/categories';
import { historyFloor } from '../domain/entitlements';
import { toAppError } from '../domain/errors';
import { formatMoney, toMinor } from '../domain/money';
import type { ScreenProps } from '../navigation/types';
import { useAuth } from '../state/auth';
import { uuid } from '../state/ids';
import { invalidate } from '../state/invalidate';
import { usePremium } from '../state/premium';
import { useSync } from '../state/sync';
import { Icon } from '../ui/Icon';
import { PremiumLock } from '../ui/Premium';
import { Enter } from '../ui/Motion';
import { useToast } from '../ui/Toast';
import { Amount, Approx, Banner, Body, Button, ErrorState, Loading, Avatar, Row, Screen, Section, Tag } from '../ui/components';
import { minTouch, radius, space, tabular, type, useColors } from '../theme';
import { formatDay, nameMap, useGroup } from './groupData';
import { showDialog } from '../ui/Dialog';
import { t, useDirection } from '../i18n';

export function ExpenseScreen({ navigation, route }: ScreenProps<'Expense'>) {
  const { groupId, expenseId } = route.params;
  const c = useColors();
  const { userId } = useAuth();
  const { online } = useSync();
  const { data, loading, error, refresh } = useGroup(groupId, expenseId);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [voidKey] = useState(uuid);
  const toast = useToast();
  const premium = usePremium();

  if (loading && !data) {
    return <Loading label={t('Loading expense')} />;
  }
  const e = data?.expenses.find(x => x.id === expenseId);
  if (data && !e && historyFloor(premium.ent, Date.now(), groupId)) {
    // Older expenses are hidden on the Free plan (never deleted); offer the upgrade.
    return (
      <Screen>
        <ErrorState
          title={t('Expense not available')}
          message={t('It may be older than the history the Free plan shows, or it was removed from this group.')}
          onRetry={refresh}
          secondaryLabel={t('Go back')}
          onSecondary={() => navigation.goBack()}
        />
        <PremiumLock feature="history_unlimited" groupId={groupId} />
      </Screen>
    );
  }
  if (!data || !e) {
    return (
      <ErrorState
        title={data && !e ? t('Expense not available') : undefined}
        message={data && !e ? t('It may have been removed from this group.') : error?.userMessage ?? t('This expense could not be loaded.')}
        onRetry={refresh}
        secondaryLabel={t('Go back')}
        onSecondary={() => navigation.goBack()}
      />
    );
  }
  const nameOf = nameMap(data.members);
  const voided = !!e.deleted_at;
  const archived = !!data.group.archived_at;
  const you = (id: string) => (id === userId ? ` (${t('you')})` : '');

  const confirmDelete = () =>
    showDialog(
      t('Delete this expense?'),
      t('It stays in the history, crossed out, and stops counting toward balances. Everyone in the group will see it was deleted.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Delete'),
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            setActionError(null);
            try {
              await voidExpense(e.id, null, voidKey);
              invalidate(`group:${groupId}`);
              invalidate('groups');
              invalidate('activity');
              toast(t('Expense deleted'));
            } catch (err) {
              setActionError(toAppError(err).userMessage);
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );

  return (
    <Screen>
      {actionError ? <Banner icon="alert" tone="error" text={actionError} /> : null}
      {voided ? (
        <Banner icon="trash" text={`${t('Deleted on {date}', { date: formatDay(e.deleted_at!) })}${e.delete_reason ? `: ${e.delete_reason}` : ''}. ${t('Not counted in balances.')}`} />
      ) : null}
      <Enter style={{ gap: space.sm }}>
        <Text style={[type.title, { color: c.textPrimary }, voided && { textDecorationLine: 'line-through' }]}>{e.title}</Text>
        <Amount minor={toMinor(e.amount_minor)} currency={e.currency} struck={voided} style={type.largeTitle} />
        {voided ? null : <Approx minor={toMinor(e.amount_minor)} currency={e.currency} style={type.callout} />}
        <View style={styles.meta}>
          <Icon name={categoryOf(e.category).icon} color={c.textSecondary} size={16} />
          <Body secondary>
            {t(categoryOf(e.category).label)} · {formatDay(e.expense_date)}
            {e.version > 1 ? ` · ${t('edited')}` : ''}
          </Body>
        </View>
      </Enter>

      <Enter index={1}>
        <Section title={t('Paid by')}>
          <Row title={`${nameOf(e.paid_by)}${you(e.paid_by)}`} left={<Avatar userId={e.paid_by} name={nameOf(e.paid_by)} />} right={<Amount minor={toMinor(e.amount_minor)} currency={e.currency} />} />
        </Section>
      </Enter>

      <Enter index={2}>
        <Section title={t('Split')} footer={e.splits.some(s => s.user_id === e.paid_by) ? undefined : t('The payer is not part of this split.')}>
          {e.splits.map(s => (
            <Row
              key={s.user_id}
              title={`${nameOf(s.user_id)}${you(s.user_id)}`}
              left={<Avatar userId={s.user_id} name={nameOf(s.user_id)} />}
              right={<Text style={[type.body, tabular, { color: c.textPrimary }]}>{formatMoney(toMinor(s.share_minor), e.currency)}</Text>}
              accessibilityLabel={t('{name} owes {amount}', { name: nameOf(s.user_id), amount: formatMoney(toMinor(s.share_minor), e.currency) })}
            />
          ))}
        </Section>
      </Enter>

      {e.notes ? (
        <Section title={t('Notes')}>
          <Row title={e.notes} />
        </Section>
      ) : null}

      {e.receipt_path ? (
        <Section title={t('Receipt')}>
          <Receipt path={e.receipt_path} />
        </Section>
      ) : null}

      <Section>
        <Row title={t('Added by')} right={<Text style={[type.callout, { color: c.textSecondary }]}>{nameOf(e.created_by)}{you(e.created_by)}</Text>} />
        {e.updated_by ? (
          <Row title={t('Last edited by')} right={<Text style={[type.callout, { color: c.textSecondary }]}>{nameOf(e.updated_by)}{you(e.updated_by)}</Text>} />
        ) : null}
      </Section>

      {!voided && !archived ? (
        <View style={{ gap: space.md }}>
          {!online ? <Tag label={t('Editing and deleting need a connection')} tone="muted" /> : null}
          <Button label={t('Edit expense')} kind="secondary" icon="edit" disabled={!online} onPress={() => navigation.navigate('ExpenseForm', { groupId, expenseId })} />
          <Button label={t('Delete expense')} kind="destructive" icon="trash" disabled={!online} busy={busy} onPress={confirmDelete} />
        </View>
      ) : null}
    </Screen>
  );
}

/** The receipt photo; tap to see it full screen. */
function Receipt({ path }: { path: string }) {
  const c = useColors();
  const direction = useDirection();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    receiptUrl(path).then(
      u => live && (u ? setUrl(u) : setFailed(true)),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [path]);
  if (failed) {
    return <Row title={t("The receipt couldn't be loaded.")} />;
  }
  return (
    <>
      <Pressable onPress={() => url && setOpen(true)} accessibilityRole="imagebutton" accessibilityLabel={t('Receipt photo. Opens full screen.')}>
        {url ? (
          <Image source={{ uri: url }} style={styles.receipt} resizeMode="cover" />
        ) : (
          <View style={[styles.receipt, { backgroundColor: c.surfaceMuted }]} />
        )}
      </Pressable>
      <Modal visible={open} animationType="fade" onRequestClose={() => setOpen(false)} supportedOrientations={['portrait', 'landscape']}>
        <View style={[styles.viewer, { direction }]}>
          {url ? <Image source={{ uri: url }} style={StyleSheet.absoluteFill} resizeMode="contain" /> : null}
          <Pressable onPress={() => setOpen(false)} style={styles.close} accessibilityRole="button" accessibilityLabel={t('Close receipt')} hitSlop={8}>
            <Icon name="close" color="#FFFFFF" size={24} />
          </Pressable>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 },
  receipt: { width: '100%', aspectRatio: 3 / 4, maxHeight: 420, borderRadius: radius.md },
  viewer: { flex: 1, backgroundColor: '#000000' },
  close: { position: 'absolute', top: 56, end: space.lg, width: minTouch, height: minTouch, borderRadius: minTouch / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF26' },
});
