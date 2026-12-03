import React, { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { updateProfile } from '../data/api';
import { CURRENCIES, Currency, getCurrency } from '../domain/currencies';
import { toAppError } from '../domain/errors';
import { formatMoney, toMinor } from '../domain/money';
import type { RootStackParamList, ScreenProps } from '../navigation/types';
import { useAuth } from '../state/auth';
import { useSync } from '../state/sync';
import { useToast } from '../ui/Toast';
import { Icon } from '../ui/Icon';
import {
  Avatar, Banner, Button, Card, EmptyState, Row, Screen, Section, SectionHeader, Segmented, TabScreen, Tag, TextField,
} from '../ui/components';
import { Lockup } from '../ui/Logo';
import { Enter } from '../ui/Motion';
import { minTouch, radius, space, ThemeMode, type, useColors, useTheme } from '../theme';
import { formatDay } from './groupData';

export function ProfileScreen() {
  const c = useColors();
  const { mode, setMode } = useTheme();
  const { profile, userId, session, refreshProfile, signOut } = useAuth();
  const { items } = useSync();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute();
  const picked = (route.params as { pickedCurrency?: string } | undefined)?.pickedCurrency;
  const [name, setName] = useState(profile?.display_name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => setName(profile?.display_name ?? ''), [profile?.display_name]);

  const save = async (fields: { display_name?: string; default_currency?: string }, done: string) => {
    if (!userId || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateProfile(userId, fields);
      await refreshProfile();
      toast(done);
    } catch (e) {
      setError(toAppError(e).userMessage);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (picked && profile && picked !== profile.default_currency) {
      save({ default_currency: picked }, `Default currency set to ${picked}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);

  const currency = profile?.default_currency ?? 'USD';
  const doSignOut = () => {
    const waiting = items.length;
    Alert.alert(
      'Sign out?',
      waiting
        ? `${waiting} ${waiting === 1 ? 'entry is' : 'entries are'} still waiting to sync. They stay on this phone and sync next time you sign in to this account.`
        : 'Saved data for this account will be removed from this phone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: () => signOut() },
      ],
    );
  };

  return (
    <TabScreen title="Profile">
      {error ? <Banner icon="alert" tone="error" text={error} /> : null}
      <Enter>
        <Card padded style={styles.idCard}>
          <Avatar userId={userId ?? 'me'} name={profile?.display_name ?? '?'} size={56} />
          <View style={styles.flex}>
            <Text style={[type.title2, { color: c.textPrimary }]} numberOfLines={1}>
              {profile?.display_name ?? 'You'}
            </Text>
            <Text style={[type.footnote, { color: c.textSecondary }]} numberOfLines={1}>
              {session?.user.email ?? ''}
            </Text>
          </View>
        </Card>
      </Enter>

      <Enter index={1} style={styles.block}>
        <SectionHeader title="Appearance" />
        <Segmented<ThemeMode>
          label="Appearance"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'system', label: 'System', icon: 'device' },
            { value: 'light', label: 'Light', icon: 'sun' },
            { value: 'dark', label: 'Dark', icon: 'moon' },
          ]}
        />
      </Enter>

      <Enter index={2} style={styles.block}>
        <SectionHeader title="Your name" />
        <TextField
          label="Display name"
          value={name}
          onChangeText={setName}
          maxLength={80}
          helper="Shown to people in your groups."
          error={!name.trim() && profile ? 'Enter a name.' : null}
        />
        <Button
          label="Save name"
          kind="secondary"
          disabled={!name.trim() || name.trim() === profile?.display_name}
          busy={busy}
          onPress={() => save({ display_name: name.trim() }, 'Name saved')}
        />
      </Enter>

      <Enter index={3}>
        <Section title="Preferences" footer="Used as the starting currency when you create a group.">
          <Row
            title="Default currency"
            left={<Icon name="wallet" color={c.link} size={22} />}
            right={<Text style={[type.callout, { color: c.textSecondary }]}>{currency}</Text>}
            onPress={() => nav.navigate('CurrencyPicker', { selected: currency, returnTo: 'Profile' })}
            chevron
            accessibilityLabel={`Default currency, ${getCurrency(currency).name}`}
          />
          <Row
            title="Waiting to sync"
            left={<Icon name="cloud" color={c.link} size={22} />}
            right={items.length ? <Tag label={`${items.length}`} tone={items.some(i => i.status === 'failed') ? 'failed' : 'pending'} /> : <Tag label="All synced" tone="muted" />}
            onPress={() => nav.navigate('SyncQueue')}
            chevron
          />
          <Row
            title="All activity"
            left={<Icon name="clock" color={c.link} size={22} />}
            onPress={() => nav.navigate('Activity')}
            chevron
          />
        </Section>
      </Enter>

      <Button label="Sign out" kind="secondary" icon="logout" onPress={doSignOut} />
      <View style={styles.footer}>
        <Lockup size={22} />
        <Text style={[type.footnote, { color: c.textSecondary }]}>Split Smart. Live Better.</Text>
        <Text style={[type.footnote, styles.center, { color: c.textSecondary }]}>Deleting your account isn't available in the app yet.</Text>
      </View>
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  idCard: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  block: { gap: space.md },
  footer: { alignItems: 'center', gap: space.xs, paddingTop: space.lg },
});

export function CurrencyPickerScreen({ navigation, route }: ScreenProps<'CurrencyPicker'>) {
  const c = useColors();
  const { selected, returnTo, groupId } = route.params;
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? CURRENCIES.filter(x => x.code.toLowerCase().includes(s) || x.name.toLowerCase().includes(s)) : CURRENCIES;
  }, [q]);

  const choose = (cur: Currency) => {
    if (returnTo === 'Profile') {
      navigation.popTo('Tabs', { screen: 'Profile', params: { pickedCurrency: cur.code } } as never);
    } else if (returnTo === 'GroupSettings') {
      navigation.popTo('GroupSettings', { groupId: groupId!, pickedCurrency: cur.code });
    } else {
      navigation.popTo('CreateGroup', { pickedCurrency: cur.code });
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <View style={{ padding: space.lg, paddingBottom: space.sm }}>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search currencies"
          placeholderTextColor={c.textSecondary}
          autoCorrect={false}
          accessibilityLabel="Search currencies"
          style={[type.body, { color: c.textPrimary, backgroundColor: c.surface, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, minHeight: 48, paddingHorizontal: space.md }]}
        />
      </View>
      <FlatList
        data={list}
        keyExtractor={x => x.code}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={20}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space['3xl'] }}
        ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.border, marginLeft: space.lg }} />}
        ListEmptyComponent={<EmptyState title="No match" body="Try a currency code like PKR or a name like Euro." />}
        renderItem={({ item }) => {
          const on = item.code === selected;
          return (
            <Pressable
              onPress={() => choose(item)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${item.name}, ${item.code}`}
              style={{ minHeight: minTouch + 8, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, backgroundColor: c.surface }}>
              <Text style={[type.headline, { color: c.textPrimary, width: 52 }]}>{item.code}</Text>
              <Text style={[type.body, { color: c.textSecondary, flex: 1 }]}>{item.name}</Text>
              {on ? <Icon name="check" color={c.link} size={20} /> : null}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

export function SyncQueueScreen({ navigation }: ScreenProps<'SyncQueue'>) {
  const c = useColors();
  const { items, retry, discard, online, syncNow } = useSync();
  if (!items.length) {
    return (
      <Screen>
        <EmptyState title="Everything is synced" body="Expenses and payments you add offline wait here until they reach the server." />
      </Screen>
    );
  }
  return (
    <Screen>
      {!online ? <Banner icon="offline" text="You're offline. These will sync automatically when you're back." /> : null}
      <Section title="Waiting to sync" footer="Saved on this phone. Failed entries are kept until you fix or discard them.">
        {items.map(i => {
          const isExpense = i.operation === 'create_expense';
          const title = isExpense && i.operation === 'create_expense' ? i.payload.title : 'Payment';
          const day = i.operation === 'create_expense' ? i.payload.expense_date : i.payload.settled_at;
          return (
            <View key={i.id} style={{ padding: space.lg, gap: space.sm }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
                <Text style={[type.headline, { color: c.textPrimary, flex: 1 }]}>{title}</Text>
                <Text style={[type.headline, { color: c.textPrimary, fontVariant: ['tabular-nums'] }]}>
                  {formatMoney(toMinor(i.payload.amount_minor), i.payload.currency)}
                </Text>
              </View>
              <Text style={[type.footnote, { color: c.textSecondary }]}>
                {formatDay(day)} · {i.attempt_count} {i.attempt_count === 1 ? 'attempt' : 'attempts'}
              </Text>
              {i.status === 'failed' ? (
                <Text style={[type.callout, { color: c.danger }]}>{i.last_error ?? 'Could not be saved.'}</Text>
              ) : i.last_error ? (
                <Text style={[type.footnote, { color: c.warning }]}>Will retry: {i.last_error}</Text>
              ) : (
                <Tag label="Waiting to sync" tone="pending" />
              )}
              <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
                <Button label="Retry now" kind="secondary" icon="retry" onPress={() => retry(i.id)} />
                {isExpense && i.status === 'failed' ? (
                  <Button label="Edit" kind="secondary" icon="edit" onPress={() => navigation.navigate('ExpenseForm', { groupId: i.group_id, draftId: i.id })} />
                ) : null}
                <Button
                  label="Discard"
                  kind="destructive"
                  onPress={() =>
                    Alert.alert('Discard this entry?', 'It has not reached the server and will be deleted from this phone.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Discard', style: 'destructive', onPress: () => discard(i.id) },
                    ])
                  }
                />
              </View>
            </View>
          );
        })}
      </Section>
      <Button label="Sync now" icon="retry" onPress={syncNow} disabled={!online} />
    </Screen>
  );
}
