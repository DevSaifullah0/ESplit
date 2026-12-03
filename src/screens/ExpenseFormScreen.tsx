import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { updateExpense } from '../data/api';
import { currencySymbol, getCurrency } from '../domain/currencies';
import { toAppError } from '../domain/errors';
import { amountProblem, formatMoney, minorToInput, parseAmount, toMinor } from '../domain/money';
import { checkCustomSplit, equalSplit, Share } from '../domain/split';
import type { ScreenProps } from '../navigation/types';
import ReAnimated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { useUnsavedChanges } from '../navigation/useUnsavedChanges';
import { useAuth } from '../state/auth';
import { localDate, uuid } from '../state/ids';
import { invalidate } from '../state/invalidate';
import { useSync } from '../state/sync';
import type { ExpensePayload } from '../sync/outbox';
import { haptic } from '../ui/haptics';
import { Enter } from '../ui/Motion';
import { Tappable } from '../ui/Tappable';
import { useToast } from '../ui/Toast';
import {
  Banner, Body, Button, Check, ErrorState, Loading, Avatar, Section, Segmented, TextField,
} from '../ui/components';
import { durations, fonts, minTouch, radius, space, tabular, type, useColors } from '../theme';
import { activeMembers, useGroup } from './groupData';

type Mode = 'equal' | 'exact';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validDate(s: string): boolean {
  if (!DATE_RE.test(s)) {
    return false;
  }
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function ExpenseFormScreen({ navigation, route }: ScreenProps<'ExpenseForm'>) {
  const { groupId, expenseId, draftId } = route.params;
  const c = useColors();
  const { userId } = useAuth();
  const { enqueue, discard, items, online } = useSync();
  const { data, loading, error: loadError, refresh } = useGroup(groupId, expenseId);

  const [title, setTitle] = useState('');
  const [amountText, setAmountText] = useState('');
  const [paidBy, setPaidBy] = useState<string | null>(null);
  const [date, setDate] = useState(localDate());
  const [notes, setNotes] = useState('');
  const [mode, setMode] = useState<Mode>('equal');
  const [included, setIncluded] = useState<Set<string>>(new Set());
  const [exact, setExact] = useState<Record<string, string>>({});
  const [initialised, setInitialised] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editKey] = useState(uuid);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const inFlight = useRef(false);
  const toast = useToast();

  const members = useMemo(() => (data ? activeMembers(data.members) : []), [data]);
  const currency = data?.group.base_currency ?? 'USD';
  const exponent = getCurrency(currency).exponent;
  const editing = data?.expenses.find(e => e.id === expenseId) ?? null;
  const draft = items.find(i => i.id === draftId && i.operation === 'create_expense');

  // Prefill once: from the expense being edited, a failed draft, or defaults.
  useEffect(() => {
    if (initialised || !data) {
      return;
    }
    const exp = getCurrency(data.group.base_currency).exponent;
    const fill = (p: { title: string; notes: string | null; amount: bigint; paid_by: string; date: string; splits: Share[] }) => {
      setTitle(p.title);
      setNotes(p.notes ?? '');
      setAmountText(minorToInput(p.amount, exp));
      setPaidBy(p.paid_by);
      setDate(p.date);
      setIncluded(new Set(p.splits.filter(s => s.share_minor > 0n).map(s => s.user_id)));
      const eq = equalSplit(p.amount, p.splits.map(s => s.user_id));
      const isEqual = eq.length === p.splits.length && eq.every(e => p.splits.find(s => s.user_id === e.user_id)?.share_minor === e.share_minor);
      setMode(isEqual ? 'equal' : 'exact');
      setExact(Object.fromEntries(p.splits.map(s => [s.user_id, minorToInput(s.share_minor, exp)])));
    };
    if (expenseId) {
      const e = data.expenses.find(x => x.id === expenseId);
      if (!e) {
        return;
      }
      fill({
        title: e.title,
        notes: e.notes,
        amount: toMinor(e.amount_minor),
        paid_by: e.paid_by,
        date: e.expense_date,
        splits: e.splits.map(s => ({ user_id: s.user_id, share_minor: toMinor(s.share_minor) })),
      });
    } else if (draft && draft.operation === 'create_expense') {
      const p = draft.payload;
      fill({
        title: p.title,
        notes: p.notes,
        amount: BigInt(p.amount_minor),
        paid_by: p.paid_by,
        date: p.expense_date,
        splits: p.splits.map(s => ({ user_id: s.user_id, share_minor: BigInt(s.share_minor) })),
      });
    } else {
      const ids = activeMembers(data.members).map(m => m.user_id);
      setPaidBy(ids.includes(userId ?? '') ? userId : ids[0] ?? null);
      setIncluded(new Set(ids));
    }
    setInitialised(true);
  }, [initialised, data, expenseId, draft, userId]);

  const amount = parseAmount(amountText, exponent);
  const amountError = amountProblem(amountText, exponent);

  // Unsaved-changes guard: compare against the form as it was first filled in.
  const formState = JSON.stringify([title, amountText, paidBy, date, notes, mode, [...included].sort(), exact]);
  useEffect(() => {
    if (initialised && snapshot === null) {
      setSnapshot(formState);
    }
  }, [initialised, snapshot, formState]);
  const leave = useUnsavedChanges(snapshot !== null && formState !== snapshot, expenseId ? "Your edits to this expense haven't been saved." : "This expense hasn't been saved.");

  // Split preview, recomputed on every change.
  const split = useMemo(() => {
    if (!amount || amount <= 0n) {
      return { shares: [] as Share[], problem: null as string | null };
    }
    if (mode === 'equal') {
      const ids = [...included];
      return ids.length
        ? { shares: equalSplit(amount, ids), problem: null }
        : { shares: [], problem: 'Choose at least one person to split with.' };
    }
    const shares: Share[] = [];
    for (const m of members) {
      const t = exact[m.user_id]?.trim();
      if (!t) {
        continue;
      }
      const v = parseAmount(t, exponent);
      if (v === null) {
        const why = amountProblem(t, exponent) ?? 'Check the amount.';
        return { shares: [], problem: `${m.profile?.display_name ?? 'A member'}'s amount: ${why}` };
      }
      shares.push({ user_id: m.user_id, share_minor: v });
    }
    const check = checkCustomSplit(amount, shares);
    if (check.ok) {
      return { shares, problem: null };
    }
    if (check.reason === 'TOTAL_MISMATCH') {
      const d = check.difference;
      return {
        shares,
        problem: d > 0n ? `${formatMoney(d, currency)} left to assign.` : `Over by ${formatMoney(-d, currency)}.`,
      };
    }
    return {
      shares,
      problem: check.reason === 'NEGATIVE' ? "Amounts can't be negative." : 'Enter at least one person\'s amount.',
    };
  }, [amount, mode, included, exact, members, exponent, currency]);

  const titleOk = title.trim().length > 0;
  const dateOk = validDate(date);
  const canSave = titleOk && !!amount && amount > 0n && !!paidBy && dateOk && !split.problem && split.shares.length > 0 && !busy;
  // The first thing still stopping the save, said plainly under the button.
  const missing = !amountText.trim()
    ? 'Enter the amount.'
    : amountError
      ? 'Fix the amount.'
      : !titleOk
        ? 'Add what it was for.'
        : !paidBy
          ? 'Choose who paid.'
          : !dateOk
            ? 'Fix the date.'
            : split.problem
              ? 'Fix the split.'
              : null;

  const save = async () => {
    // The ref stops a fast double tap from queueing the same expense twice.
    if (!canSave || !amount || !paidBy || inFlight.current) {
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      if (expenseId && editing) {
        await updateExpense(
          expenseId,
          editing.version,
          { title: title.trim(), notes: notes.trim() || null, amount_minor: amount, paid_by: paidBy, expense_date: date, splits: split.shares },
          editKey,
        );
        invalidate(`group:${groupId}`);
        invalidate('groups');
        invalidate('activity');
        toast('Changes saved');
        leave(() => navigation.goBack());
        return;
      }
      const payload: ExpensePayload = {
        group_id: groupId,
        title: title.trim(),
        notes: notes.trim() || null,
        amount_minor: amount.toString(),
        currency,
        paid_by: paidBy,
        expense_date: date,
        splits: split.shares.map(s => ({ user_id: s.user_id, share_minor: s.share_minor.toString() })),
      };
      // Saved locally first; syncs now or whenever the connection returns.
      await enqueue({ operation: 'create_expense', payload });
      if (draftId) {
        await discard(draftId);
      }
      // Not "saved" until the server confirms: the row shows "Waiting to sync" until then.
      toast(online ? 'Expense saved on this phone. Syncing now.' : "Saved on this phone. It syncs when you're back online.", 'pending');
      leave(() => navigation.goBack());
    } catch (e) {
      const err = toAppError(e);
      if (err.code === 'STALE_VERSION') {
        Alert.alert('Changed by someone else', err.userMessage, [{ text: 'Reload', onPress: async () => {
              // Refill only from the fresh copy; refilling from the stale one would pair old values with the new version.
              await refresh();
              setSnapshot(null);
              setInitialised(false);
            } }]);
      }
      setError(err.userMessage);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (loading && !data) {
    return <Loading label="Loading group" />;
  }
  if (!data) {
    return <ErrorState message={loadError?.userMessage ?? 'This group could not be loaded.'} onRetry={refresh} />;
  }
  if (expenseId && !online) {
    return <ErrorState message="Editing needs a connection so nobody's changes are overwritten. Try again when you're online." onRetry={refresh} />;
  }
  // Never fall through to "create" when the expense being edited is gone.
  if (expenseId && (!editing || editing.deleted_at)) {
    return (
      <ErrorState
        title={editing?.deleted_at ? 'This expense was deleted' : 'Expense not available'}
        message={editing?.deleted_at ? "Deleted expenses can't be edited. Its history is still in the group." : "It may have been deleted, or you're no longer in this group."}
        onRetry={editing ? undefined : refresh}
        secondaryLabel="Go back"
        onSecondary={() => navigation.goBack()}
      />
    );
  }
  const activeIds = new Set(members.map(m => m.user_id));
  const formerInvolved = editing
    ? [editing.paid_by, ...editing.splits.filter(x => toMinor(x.share_minor) > 0n).map(x => x.user_id)].some(id => !activeIds.has(id))
    : false;

  const shareOf = (id: string) => split.shares.find(s => s.user_id === id)?.share_minor;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={96}>
      <View style={{ flex: 1 }}>
        <ScrollForm>
          {error ? <Banner icon="alert" tone="error" text={error} /> : null}
          {formerInvolved ? (
            <Banner icon="alert" text="Someone in this expense has left the group. To save changes, choose a current member as payer and split only between current members." />
          ) : null}
          <AmountInput
            value={amountText}
            onChangeText={setAmountText}
            currency={currency}
            exponent={exponent}
            error={amountError}
            autoFocus={!expenseId && !draftId}
          />
          <TextField label="What was it for?" value={title} onChangeText={setTitle} placeholder="e.g. Dinner at Monal" maxLength={120} />

          <Section title="Paid by">
            {members.map(m => (
              <ChoiceRow
                key={m.user_id}
                selected={paidBy === m.user_id}
                onPress={() => setPaidBy(m.user_id)}
                userId={m.user_id}
                name={`${m.profile?.display_name ?? 'Member'}${m.user_id === userId ? ' (you)' : ''}`}
                radio
              />
            ))}
          </Section>

          <View style={{ gap: space.sm }}>
            <Text style={[type.footnote, { color: c.textSecondary, fontFamily: fonts.semibold }]}>Split</Text>
            <Segmented
              label="Split method"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'equal', label: 'Equally' },
                { value: 'exact', label: 'Exact amounts' },
              ]}
            />
          </View>

          <Enter key={mode}>
            <Section
              title={mode === 'equal' ? 'Split between' : `Amounts (${currency})`}
              footer={mode === 'equal' ? 'Any leftover smallest unit goes to the first people in a fixed order, so totals always match.' : undefined}>
              {members.map(m => {
                const name = `${m.profile?.display_name ?? 'Member'}${m.user_id === userId ? ' (you)' : ''}`;
                const share = shareOf(m.user_id);
                if (mode === 'equal') {
                  const on = included.has(m.user_id);
                  return (
                    <ChoiceRow
                      key={m.user_id}
                      selected={on}
                      userId={m.user_id}
                      name={name}
                      onPress={() => {
                        const next = new Set(included);
                        if (on) {
                          next.delete(m.user_id);
                        } else {
                          next.add(m.user_id);
                        }
                        setIncluded(next);
                      }}
                      trailing={on && share !== undefined ? formatMoney(share, currency) : 'Not included'}
                    />
                  );
                }
                return (
                  <View key={m.user_id} style={styles.exactRow}>
                    <Avatar userId={m.user_id} name={m.profile?.display_name ?? '?'} size={32} photo={m.profile?.avatar_url} />
                    <Text style={[type.body, { color: c.textPrimary, flex: 1 }]} numberOfLines={1}>{name}</Text>
                    <TextInput
                      value={exact[m.user_id] ?? ''}
                      onChangeText={t => setExact({ ...exact, [m.user_id]: t })}
                      keyboardType={exponent === 0 ? 'number-pad' : 'decimal-pad'}
                      placeholder="0"
                      placeholderTextColor={c.textSecondary}
                      accessibilityLabel={`${name}'s share in ${currency}`}
                      style={[type.body, tabular, styles.exactInput, { color: c.textPrimary, borderColor: c.border, backgroundColor: c.background }]}
                    />
                  </View>
                );
              })}
            </Section>
          </Enter>
          {split.problem ? (
            <Text style={[type.callout, { color: c.danger, fontFamily: fonts.semibold }]} accessibilityLiveRegion="polite">
              {split.problem}
            </Text>
          ) : amount && split.shares.length ? (
            <Text style={[type.callout, { color: c.success, fontFamily: fonts.semibold }]} accessibilityLiveRegion="polite">
              Adds up to {formatMoney(amount, currency)}.
            </Text>
          ) : null}

          <View style={{ gap: space.sm }}>
            <TextField label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" error={date && !dateOk ? 'Use the format YYYY-MM-DD.' : null} />
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Chip label="Today" on={date === localDate()} onPress={() => setDate(localDate())} />
              <Chip label="Yesterday" on={date === localDate(-1)} onPress={() => setDate(localDate(-1))} />
            </View>
          </View>
          <TextField label="Notes (optional)" value={notes} onChangeText={setNotes} multiline maxLength={1000} />
          {!expenseId ? (
            <Body secondary>
              {online ? 'Saved on this phone first, then synced.' : "You're offline. This is saved on this phone and syncs when you're back online."}
            </Body>
          ) : null}
        </ScrollForm>
        <View style={[styles.footer, { backgroundColor: c.background, borderTopColor: c.border }]}>
          <Button label={expenseId ? 'Save changes' : 'Save expense'} disabled={!canSave} busy={busy} onPress={save} />
          {missing && !busy ? (
            <Text style={[type.footnote, styles.centerText, { color: c.textSecondary }]} accessibilityLiveRegion="polite">
              {missing}
            </Text>
          ) : null}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

function ScrollForm({ children }: { children: React.ReactNode }) {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space['2xl'], paddingBottom: space['3xl'] }}>
      {children}
    </ScrollView>
  );
}

function ChoiceRow({ selected, onPress, userId, name, radio, trailing }: {
  selected: boolean;
  onPress: () => void;
  userId: string;
  name: string;
  radio?: boolean;
  trailing?: string;
}) {
  const c = useColors();
  return (
    <Pressable
      onPress={() => {
        haptic.selection();
        onPress();
      }}
      accessibilityRole={radio ? 'radio' : 'checkbox'}
      accessibilityState={radio ? { selected } : { checked: selected }}
      accessibilityLabel={trailing ? `${name}, ${trailing}` : name}
      android_ripple={{ color: c.surfaceMuted }}
      style={styles.choice}>
      <Avatar userId={userId} name={name} size={32} />
      <Text style={[type.body, { color: c.textPrimary, flex: 1 }]} numberOfLines={1}>{name}</Text>
      {trailing ? (
        <ReAnimated.Text key={trailing} entering={FadeIn.duration(durations.base)} style={[type.callout, tabular, { color: c.textSecondary }]}>
          {trailing}
        </ReAnimated.Text>
      ) : null}
      {radio ? (
        <View style={[styles.radio, { borderColor: selected ? c.link : c.rail }]}>
          {selected ? <ReAnimated.View entering={ZoomIn.duration(durations.fast)} style={[styles.radioDot, { backgroundColor: c.link }]} /> : null}
        </View>
      ) : (
        <Check on={selected} color={c.link} />
      )}
    </Pressable>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Tappable
      onPress={() => {
        if (!on) {
          haptic.selection();
        }
        onPress();
      }}
      scaleTo={0.95}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[styles.chip, { borderColor: on ? c.link : c.border, backgroundColor: on ? c.link : c.surface }]}>
      <Text style={[type.callout, { color: on ? c.onPrimary : c.textPrimary, fontFamily: fonts.semibold }]}>{label}</Text>
    </Tappable>
  );
}

/** The amount is the point of the form: large, centred, currency beside it. */
function AmountInput({
  value,
  onChangeText,
  currency,
  exponent,
  error,
  autoFocus,
}: {
  value: string;
  onChangeText: (t: string) => void;
  currency: string;
  exponent: number;
  error: string | null | '';
  autoFocus?: boolean;
}) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <View
      style={[
        styles.amountCard,
        { backgroundColor: c.surface, borderColor: error ? c.danger : focused ? c.secondary : c.border },
      ]}>
      <Text style={[type.label, { color: c.textSecondary }]}>Amount</Text>
      <View style={styles.amountRow}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          keyboardType={exponent === 0 ? 'number-pad' : 'decimal-pad'}
          placeholder={exponent === 0 ? '0' : `0.${'0'.repeat(exponent)}`}
          placeholderTextColor={c.rail}
          selectionColor={c.secondary}
          autoFocus={autoFocus}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          accessibilityLabel={`Amount in ${currency}`}
          accessibilityHint={error || undefined}
          style={[styles.amountInput, tabular, { color: c.textPrimary }]}
        />
        <Text style={[type.title2, { color: c.textSecondary, fontFamily: fonts.semibold }]}>{currencySymbol(currency)}</Text>
      </View>
      {error ? (
        <Text style={[type.footnote, styles.centerText, { color: c.danger }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  amountCard: { borderWidth: 1, borderRadius: radius.xl, paddingVertical: space.xl, paddingHorizontal: space.lg, alignItems: 'center', gap: space.xs },
  amountRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: space.sm, alignSelf: 'stretch' },
  amountInput: { fontFamily: fonts.bold, fontSize: 44, letterSpacing: -1, textAlign: 'center', minWidth: 80, maxWidth: '78%', padding: 0 },
  centerText: { textAlign: 'center' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, minHeight: minTouch + 12 },
  exactRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  exactInput: { width: 120, minHeight: minTouch, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.sm, textAlign: 'right' },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 12, height: 12, borderRadius: 6 },
  chip: { minHeight: minTouch, paddingHorizontal: space.lg, borderRadius: radius.full, borderWidth: 1, justifyContent: 'center' },
  footer: { padding: space.lg, gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
});
