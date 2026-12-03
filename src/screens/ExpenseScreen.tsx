import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { voidExpense } from '../data/api';
import { toAppError } from '../domain/errors';
import { formatMoney, toMinor } from '../domain/money';
import type { ScreenProps } from '../navigation/types';
import { useAuth } from '../state/auth';
import { uuid } from '../state/ids';
import { invalidate } from '../state/invalidate';
import { useSync } from '../state/sync';
import { Enter } from '../ui/Motion';
import { useToast } from '../ui/Toast';
import { Amount, Approx, Banner, Body, Button, ErrorState, Loading, Avatar, Row, Screen, Section, Tag } from '../ui/components';
import { space, tabular, type, useColors } from '../theme';
import { formatDay, nameMap, useGroup } from './groupData';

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

  if (loading && !data) {
    return <Loading label="Loading expense" />;
  }
  const e = data?.expenses.find(x => x.id === expenseId);
  if (!data || !e) {
    return (
      <ErrorState
        title={data && !e ? 'Expense not available' : undefined}
        message={data && !e ? "It may have been removed from this group." : error?.userMessage ?? 'This expense could not be loaded.'}
        onRetry={refresh}
        secondaryLabel="Go back"
        onSecondary={() => navigation.goBack()}
      />
    );
  }
  const nameOf = nameMap(data.members);
  const voided = !!e.deleted_at;
  const archived = !!data.group.archived_at;
  const you = (id: string) => (id === userId ? ' (you)' : '');

  const confirmDelete = () =>
    Alert.alert(
      'Delete this expense?',
      'It stays in the history, crossed out, and stops counting toward balances. Everyone in the group will see it was deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            setActionError(null);
            try {
              await voidExpense(e.id, null, voidKey);
              invalidate(`group:${groupId}`);
              invalidate('groups');
              invalidate('activity');
              toast('Expense deleted');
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
        <Banner icon="trash" text={`Deleted on ${formatDay(e.deleted_at!)}${e.delete_reason ? `: ${e.delete_reason}` : ''}. It no longer counts toward balances.`} />
      ) : null}
      <Enter style={{ gap: space.sm }}>
        <Text style={[type.title, { color: c.textPrimary }, voided && { textDecorationLine: 'line-through' }]}>{e.title}</Text>
        <Amount minor={toMinor(e.amount_minor)} currency={e.currency} struck={voided} style={type.largeTitle} />
        {voided ? null : <Approx minor={toMinor(e.amount_minor)} currency={e.currency} style={type.callout} />}
        <Body secondary>
          {formatDay(e.expense_date)}
          {e.version > 1 ? ' · edited' : ''}
        </Body>
      </Enter>

      <Enter index={1}>
        <Section title="Paid by">
          <Row title={`${nameOf(e.paid_by)}${you(e.paid_by)}`} left={<Avatar userId={e.paid_by} name={nameOf(e.paid_by)} />} right={<Amount minor={toMinor(e.amount_minor)} currency={e.currency} />} />
        </Section>
      </Enter>

      <Enter index={2}>
        <Section title="Split" footer={e.splits.some(s => s.user_id === e.paid_by) ? undefined : 'The payer is not part of this split.'}>
          {e.splits.map(s => (
            <Row
              key={s.user_id}
              title={`${nameOf(s.user_id)}${you(s.user_id)}`}
              left={<Avatar userId={s.user_id} name={nameOf(s.user_id)} />}
              right={<Text style={[type.body, tabular, { color: c.textPrimary }]}>{formatMoney(toMinor(s.share_minor), e.currency)}</Text>}
              accessibilityLabel={`${nameOf(s.user_id)} owes ${formatMoney(toMinor(s.share_minor), e.currency)}`}
            />
          ))}
        </Section>
      </Enter>

      {e.notes ? (
        <Section title="Notes">
          <Row title={e.notes} />
        </Section>
      ) : null}

      <Section>
        <Row title="Added by" right={<Text style={[type.callout, { color: c.textSecondary }]}>{nameOf(e.created_by)}{you(e.created_by)}</Text>} />
        {e.updated_by ? (
          <Row title="Last edited by" right={<Text style={[type.callout, { color: c.textSecondary }]}>{nameOf(e.updated_by)}{you(e.updated_by)}</Text>} />
        ) : null}
      </Section>

      {!voided && !archived ? (
        <View style={{ gap: space.md }}>
          {!online ? <Tag label="Editing and deleting need a connection" tone="muted" /> : null}
          <Button label="Edit expense" kind="secondary" icon="edit" disabled={!online} onPress={() => navigation.navigate('ExpenseForm', { groupId, expenseId })} />
          <Button label="Delete expense" kind="destructive" icon="trash" disabled={!online} busy={busy} onPress={confirmDelete} />
        </View>
      ) : null}
    </Screen>
  );
}
