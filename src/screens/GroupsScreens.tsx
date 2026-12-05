import React, { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { createGroup, fetchGroups, GroupSummary, joinGroup, previewInvite } from '../data/api';
import { DEFAULT_CURRENCY, getCurrency } from '../domain/currencies';
import { toAppError } from '../domain/errors';
import { toMinor } from '../domain/money';
import type { RootStackParamList, ScreenProps } from '../navigation/types';
import { useUnsavedChanges } from '../navigation/useUnsavedChanges';
import { useToast } from '../ui/Toast';
import { useAuth } from '../state/auth';
import { uuid } from '../state/ids';
import { invalidate } from '../state/invalidate';
import { useResource } from '../state/useResource';
import { GroupAvatar } from '../ui/GroupAvatar';
import { Icon } from '../ui/Icon';
import {
  Approx, Banner, Body, Button, describeNet, EmptyState, ErrorState, IconButton, Loading, Row, Screen, Section, SectionHeader, TabScreen,
  TextField, toneColor,
} from '../ui/components';
import { SyncBanner } from '../ui/SyncBanner';
import { Enter } from '../ui/Motion';
import { Tappable } from '../ui/Tappable';
import { fonts, radius, shadows, space, tabular, type, useColors } from '../theme';
import { t, tn } from '../i18n';

type Nav = NativeStackNavigationProp<RootStackParamList>;

function GroupCard({ g, onPress }: { g: GroupSummary; onPress: () => void }) {
  const c = useColors();
  const lines = g.my_balances.length
    ? g.my_balances.map(b => describeNet(toMinor(b.net_minor), b.currency, true))
    : [describeNet(0n, g.base_currency, true)];
  return (
    <Tappable
      onPress={onPress}
      scaleTo={0.98}
      accessibilityRole="button"
      accessibilityLabel={`${g.name}${g.archived_at ? `, ${t('archived')}` : ''}. ${lines.map(l => l.text).join('. ')}`}
      style={[styles.card, shadows.sm, { backgroundColor: c.surface, borderColor: c.border, shadowColor: c.shadow }]}>
      <GroupAvatar group={g} size={44} />
      <View style={styles.cardText}>
        <Text style={[type.headline, { color: c.textPrimary }]} numberOfLines={1}>
          {g.name}
        </Text>
        <Text style={[type.footnote, { color: c.textSecondary }]} numberOfLines={1}>
          {g.archived_at ? `${t('Archived')} · ${g.base_currency}` : g.description?.trim() || g.base_currency}
        </Text>
      </View>
      <View style={styles.cardRight}>
        {lines.map((l, i) => (
          <Text key={i} style={[type.footnote, tabular, styles.right, { color: toneColor(c, l.tone), fontFamily: fonts.semibold }]}>
            {l.text}
          </Text>
        ))}
        {g.my_balances.filter(b => toMinor(b.net_minor) !== 0n).map(b => (
          <Approx key={b.currency} minor={toMinor(b.net_minor)} currency={b.currency} style={styles.right} />
        ))}
      </View>
      <Icon name="chevron" color={c.textSecondary} size={18} />
    </Tappable>
  );
}

export function SearchField({ value, onChangeText, placeholder }: { value: string; onChangeText: (t: string) => void; placeholder: string }) {
  const c = useColors();
  return (
    <View style={[styles.search, { backgroundColor: c.surface, borderColor: c.border }]}>
      <Icon name="search" color={c.textSecondary} size={20} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.textSecondary}
        selectionColor={c.secondary}
        autoCorrect={false}
        clearButtonMode="while-editing"
        returnKeyType="search"
        accessibilityLabel={placeholder}
        style={[type.body, styles.searchInput, { color: c.textPrimary }]}
      />
      {value && Platform.OS === 'android' ? (
        <Pressable onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel={t('Clear search')} hitSlop={8} style={styles.clear}>
          <Icon name="close" color={c.textSecondary} size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function GroupsScreen() {
  const nav = useNavigation<Nav>();
  const c = useColors();
  const [q, setQ] = useState('');
  const { data, error, loading, refreshing, refresh } = useResource('groups', fetchGroups);

  if (loading && !data) {
    return <Loading label={t('Loading groups')} />;
  }
  if (error && !data) {
    return <ErrorState message={error.userMessage} onRetry={refresh} />;
  }
  const groups = data ?? [];
  const needle = q.trim().toLowerCase();
  const shown = needle ? groups.filter(g => g.name.toLowerCase().includes(needle)) : groups;
  const active = shown.filter(g => !g.archived_at);
  const archived = shown.filter(g => g.archived_at);
  const open = (g: GroupSummary) => nav.navigate('Group', { groupId: g.id, name: g.name });

  return (
    <TabScreen
      title={t('Groups')}
      right={groups.length ? <IconButton icon="plus" label={t('New group')} onPress={() => nav.navigate('CreateGroup')} /> : null}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.link} />}>
      <SyncBanner />
      {error ? <Banner icon="offline" text={`${error.userMessage} ${t('Showing saved data.')}`} /> : null}
      {groups.length === 0 ? (
        <EmptyState icon="users" title={t('No groups yet')} body={t('Create one, or join with an invite code.')}>
          <Button label={t('New group')} icon="plus" onPress={() => nav.navigate('CreateGroup')} />
          <Button label={t('Join with a code')} kind="secondary" icon="link" onPress={() => nav.navigate('JoinGroup')} />
        </EmptyState>
      ) : (
        <>
          <SearchField value={q} onChangeText={setQ} placeholder={t('Search groups')} />
          <View style={styles.buttons}>
            <View style={styles.flex}>
              <Button label={t('New group')} icon="plus" compact onPress={() => nav.navigate('CreateGroup')} />
            </View>
            <View style={styles.flex}>
              <Button label={t('Join')} kind="secondary" icon="link" compact onPress={() => nav.navigate('JoinGroup')} />
            </View>
          </View>
          {shown.length === 0 ? (
            <EmptyState icon="search" title={t('No matching groups')} body={t('Nothing called "{query}". Check the spelling or clear the search.', { query: q.trim() })} />
          ) : null}
          {active.length ? (
            <View style={styles.list}>
              <SectionHeader title={needle ? t('Results') : t('Active')} />
              {active.map((g, i) => (
                <Enter key={g.id} index={i}>
                  <GroupCard g={g} onPress={() => open(g)} />
                </Enter>
              ))}
            </View>
          ) : null}
          {archived.length ? (
            <View style={styles.list}>
              <SectionHeader title={t('Archived')} />
              {archived.map((g, i) => (
                <Enter key={g.id} index={active.length + i}>
                  <GroupCard g={g} onPress={() => open(g)} />
                </Enter>
              ))}
              <Text style={[type.footnote, { color: c.textSecondary }]}>{t('Archived groups are read-only.')}</Text>
            </View>
          ) : null}
        </>
      )}
    </TabScreen>
  );
}

/** Choose which group an expense or payment belongs to. Skipped when there's only one. */
export function PickGroupScreen({ navigation, route }: ScreenProps<'PickGroup'>) {
  const { action } = route.params;
  const [q, setQ] = useState('');
  const { data, error, loading, refresh } = useResource('groups', fetchGroups);
  const active = (data ?? []).filter(g => !g.archived_at);
  const go = useCallback(
    (g: GroupSummary) =>
      action === 'expense'
        ? navigation.replace('ExpenseForm', { groupId: g.id })
        : navigation.replace('SettleUp', { groupId: g.id }),
    [action, navigation],
  );
  const only = active.length === 1 ? active[0] : null;
  useEffect(() => {
    if (only) {
      go(only);
    }
  }, [only, go]);

  if (loading && !data) {
    return <Loading label={t('Loading groups')} />;
  }
  if (error && !data) {
    return <ErrorState message={error.userMessage} onRetry={refresh} />;
  }
  if (active.length === 0) {
    return (
      <Screen>
        <EmptyState icon="users" title={t('Start with a group')} body={action === 'expense' ? t('Expenses live in a group. Create one or join with an invite code first.') : t('Payments are recorded inside a group. Create or join one first.')}>
          <Button label={t('New group')} icon="plus" onPress={() => navigation.replace('CreateGroup')} />
          <Button label={t('Join with a code')} kind="secondary" icon="link" onPress={() => navigation.replace('JoinGroup')} />
        </EmptyState>
      </Screen>
    );
  }
  const needle = q.trim().toLowerCase();
  const shown = needle ? active.filter(g => g.name.toLowerCase().includes(needle)) : active;
  return (
    <Screen>
      <Body secondary>{action === 'expense' ? t('Which group is this expense for?') : t('Which group are you settling up in?')}</Body>
      {active.length > 6 ? <SearchField value={q} onChangeText={setQ} placeholder={t('Search groups')} /> : null}
      <View style={styles.list}>
        {shown.map(g => (
          <GroupCard key={g.id} g={g} onPress={() => go(g)} />
        ))}
      </View>
    </Screen>
  );
}

export function CurrencyField({ value, onPress, disabled, helper }: { value: string; onPress: () => void; disabled?: boolean; helper?: string }) {
  const c = useColors();
  return (
    <View style={{ gap: space.xs }}>
      <Text style={[type.footnote, { color: c.textSecondary, fontFamily: fonts.semibold }]}>{t('Currency')}</Text>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${t('Currency')}: ${getCurrency(value).name}, ${value}`}
        accessibilityHint={disabled ? helper : t('Opens the currency list')}
        accessibilityState={{ disabled: !!disabled }}
        style={{
          minHeight: 54,
          backgroundColor: c.surface,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: c.border,
          paddingHorizontal: space.md,
          flexDirection: 'row',
          alignItems: 'center',
          opacity: disabled ? 0.55 : 1,
        }}>
        <Text style={[type.body, { color: c.textPrimary, flex: 1 }]}>
          {getCurrency(value).name} <Text style={{ color: c.textSecondary, fontFamily: fonts.semibold }}>{value}</Text>
        </Text>
        {!disabled ? <Icon name="chevron" color={c.textSecondary} size={18} /> : null}
      </Pressable>
      {helper ? <Text style={[type.footnote, { color: c.textSecondary }]}>{helper}</Text> : null}
    </View>
  );
}

export function CreateGroupScreen({ navigation, route }: ScreenProps<'CreateGroup'>) {
  const { profile } = useAuth();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [currency, setCurrency] = useState(profile?.default_currency ?? DEFAULT_CURRENCY);
  const [key] = useState(uuid); // one logical create; retries reuse it
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameTouched, setNameTouched] = useState(false);
  const toast = useToast();
  const leave = useUnsavedChanges(!!(name.trim() || description.trim()), t("This group hasn't been created yet."));

  useEffect(() => {
    if (route.params?.pickedCurrency) {
      setCurrency(route.params.pickedCurrency);
    }
  }, [route.params?.pickedCurrency]);

  const save = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const g = await createGroup(name.trim(), description.trim() || null, currency, key);
      invalidate('groups');
      toast(`${g.name} created`);
      leave(() => {
        navigation.goBack();
        navigation.navigate('Group', { groupId: g.id, name: g.name });
      });
    } catch (e) {
      setError(toAppError(e).userMessage);
    } finally {
      setBusy(false);
    }
  }, [name, description, currency, key, navigation, toast, leave]);

  return (
    <Screen>
      {error ? <Banner icon="alert" tone="error" text={error} /> : null}
      <TextField
        label={t('Group name')}
        value={name}
        onChangeText={setName}
        onBlur={() => setNameTouched(true)}
        placeholder={t('e.g. Hunza trip')}
        maxLength={100}
        error={nameTouched && !name.trim() ? t('Enter a group name.') : null}
      />
      <TextField label={t('Description (optional)')} value={description} onChangeText={setDescription} maxLength={500} multiline />
      <CurrencyField
        value={currency}
        onPress={() => navigation.navigate('CurrencyPicker', { selected: currency, returnTo: 'CreateGroup' })}
        helper={t('Locked once money is recorded.')}
      />
      <Button label={t('Create group')} disabled={!name.trim()} busy={busy} onPress={save} />
    </Screen>
  );
}

/** Accepts a bare code or any text containing one (e.g. a pasted invite message). */
export function extractInviteCode(text: string): string {
  const m = text.match(/[0-9a-f]{64}/i);
  return (m ? m[0] : text.trim()).toLowerCase();
}

export function JoinGroupScreen({ navigation, route }: ScreenProps<'JoinGroup'>) {
  const [text, setText] = useState(route.params?.code ?? '');
  const [preview, setPreview] = useState<{ name: string; base_currency: string; member_count: number } | null>(null);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = extractInviteCode(text);

  const check = async () => {
    setBusy(true);
    setError(null);
    try {
      setPreview(await previewInvite(code));
    } catch (e) {
      setError(toAppError(e).userMessage);
    } finally {
      setBusy(false);
    }
  };
  // Opened from an invite link: look the group up straight away.
  const linked = route.params?.code;
  useEffect(() => {
    if (linked) {
      setText(linked);
      setPreview(null);
      setBusy(true);
      setError(null);
      previewInvite(extractInviteCode(linked))
        .then(setPreview, e => setError(toAppError(e).userMessage))
        .finally(() => setBusy(false));
    }
  }, [linked]);

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      const { group_id } = await joinGroup(code);
      invalidate('groups');
      invalidate('activity');
      toast(preview?.name ? t('You joined {name}', { name: preview.name }) : t('You joined the group'));
      navigation.goBack();
      navigation.navigate('Group', { groupId: group_id, name: preview?.name });
    } catch (e) {
      setError(toAppError(e).userMessage);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Body secondary>{t('Paste the invite code or message.')}</Body>
      {error ? <Banner icon="alert" tone="error" text={error} /> : null}
      <TextField
        label={t('Invite code')}
        value={text}
        onChangeText={t => {
          setText(t);
          setPreview(null);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        multiline
      />
      {preview ? (
        <>
          <Section title={t("You're joining")}>
            <Row title={preview.name} subtitle={`${tn(preview.member_count, '{count} member', '{count} members')} · ${preview.base_currency}`} />
          </Section>
          <Button label={t('Join {name}', { name: preview.name })} busy={busy} onPress={join} />
        </>
      ) : (
        <Button label={t('Check code')} disabled={code.length < 16} busy={busy} onPress={check} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  right: { textAlign: 'right' },
  buttons: { flexDirection: 'row', gap: space.md },
  list: { gap: space.md },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 76,
  },
  cardText: { flex: 1, gap: 2 },
  cardRight: { alignItems: 'flex-end', maxWidth: '45%' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    minHeight: 48,
  },
  searchInput: { flex: 1, paddingVertical: space.sm },
  clear: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
});
