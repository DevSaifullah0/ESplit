import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, AppState, FlatList, Linking, Platform, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { getMyPhone, getNotificationPrefs, NotificationPrefs, removeAvatar, setNotificationPrefs, updateProfile, uploadAvatar } from '../data/api';
import { CURRENCIES, Currency, currencySymbol, getCurrency } from '../domain/currencies';
import { toAppError } from '../domain/errors';
import { formatMoney, toMinor } from '../domain/money';
import type { RootStackParamList, ScreenProps } from '../navigation/types';
import { useAuth } from '../state/auth';
import { notificationsEnabled } from '../state/push';
import { useResource } from '../state/useResource';
import { PREMIUM_ENABLED } from '../config/premium';
import { usePremium } from '../state/premium';
import { useSync } from '../state/sync';
import { EmailForm, PasswordForm } from '../ui/AccountForms';
import { useToast } from '../ui/Toast';
import { haptic } from '../ui/haptics';
import { Icon, IconName } from '../ui/Icon';
import { pickPhoto } from '../ui/pickPhoto';
import {
  Avatar, Banner, Button, EmptyState, Row, Screen, Section, Skeleton, TabScreen, Tag, TextField,
} from '../ui/components';
import { Lockup } from '../ui/Logo';
import { Enter } from '../ui/Motion';
import { PhoneForm } from '../ui/PhoneForm';
import { fonts, minTouch, radius, space, type, useColors } from '../theme';
import { SUPPORT_EMAIL } from '../legal/documents';
import { formatDay } from './groupData';
import { showDialog } from '../ui/Dialog';
import { languageOf, t, tn, useLanguage } from '../i18n';


export function SettingsScreen() {
  const c = useColors();
  const { profile, userId, session, refreshProfile, signOut } = useAuth();
  const { items } = useSync();
  const premium = usePremium();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute();
  const { language } = useLanguage();
  const picked = (route.params as { pickedCurrency?: string } | undefined)?.pickedCurrency;
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const [notifications, setNotifications] = useState<boolean | null>(null);
  const prefsRes = useResource('notification-prefs', getNotificationPrefs);
  // The switches move straight away; the server copy catches up (or they move back).
  const [localPrefs, setLocalPrefs] = useState<NotificationPrefs | null>(null);
  const prefs = localPrefs ?? prefsRes.data;
  const savePrefs = (change: Partial<Pick<NotificationPrefs, 'expenses' | 'settlements'>>) => {
    if (!prefs) {
      return;
    }
    const next = { ...prefs, ...change };
    setLocalPrefs(next);
    setNotificationPrefs(next.expenses, next.settlements)
      .then(() => prefsRes.refresh())
      .then(() => setLocalPrefs(null))
      .catch(e => {
        setLocalPrefs(null);
        setError(toAppError(e).userMessage);
      });
  };

  // Re-check on focus and on return from system settings, where it's changed.
  useFocusEffect(
    useCallback(() => {
      const check = () => notificationsEnabled().then(setNotifications, () => setNotifications(false));
      check();
      const sub = AppState.addEventListener('change', s => s === 'active' && check());
      return () => sub.remove();
    }, []),
  );

  useEffect(() => {
    if (!userId || !picked || !profile || picked === profile.default_currency) {
      return;
    }
    setError(null);
    updateProfile(userId, { default_currency: picked })
      .then(refreshProfile)
      .then(() => toast(t('Default currency set to {currency}', { currency: picked })))
      .catch(e => setError(toAppError(e).userMessage));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);

  const currency = profile?.default_currency ?? 'USD';
  const doSignOut = () => {
    const waiting = items.length;
    showDialog(
      t('Sign out?'),
      waiting
        ? tn(waiting, '{count} entry is still waiting to sync. It stays on this phone and syncs next time you sign in to this account.', '{count} entries are still waiting to sync. They stay on this phone and sync next time you sign in to this account.')
        : t('Saved data for this account will be removed from this phone.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        { text: t('Sign out'), style: 'destructive', onPress: () => signOut() },
      ],
    );
  };

  const contactSupport = () =>
    Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('ESplit help')}`).catch(() =>
      showDialog(t('Contact support'), t('Email us at {email}.', { email: SUPPORT_EMAIL })),
    );

  const name = profile?.display_name ?? '';
  const email = session?.user.email ?? '';

  return (
    <TabScreen title={t('Settings')}>
      <Enter>
        <Section>
          <Row
            title={name}
            subtitle={email}
            left={<Avatar userId={userId ?? 'me'} name={name || '?'} size={56} ring={c.surface} photo={profile?.avatar_url} />}
            onPress={() => nav.navigate('Profile')}
            chevron
            accessibilityLabel={`${t('Profile')}, ${name}, ${email}`}
            accessibilityHint={t('Your photo, name, phone, email and password')}
          />
        </Section>
      </Enter>
      {error ? <Banner icon="alert" tone="error" text={error} /> : null}

      {PREMIUM_ENABLED ? (
      <Enter index={1}>
        <Section>
          <Row
            title={t('ESplit Premium')}
            subtitle={premium.source === 'subscription' ? t('Active')
              : premium.source === 'trial' ? tn(premium.trialDaysLeft, 'Free trial: {count} day left', 'Free trial: {count} days left')
              : t('Free plan')}
            left={<Icon name="bolt" color={c.accent} size={22} />}
            onPress={() => nav.navigate('Subscription')}
            chevron
          />
        </Section>
      </Enter>
      ) : null}

      <Enter index={1}>
        <Section title={t('Preferences')}>
          <Row
            title={t('Default currency')}
            left={<Icon name="wallet" color={c.link} size={22} />}
            right={<Value text={`${currency} · ${currencySymbol(currency)}`} />}
            onPress={() => nav.navigate('CurrencyPicker', { selected: currency, returnTo: 'Settings' })}
            chevron
            accessibilityLabel={`${t('Default currency')}, ${getCurrency(currency).name}`}
          />
          <Row
            title={t('Language')}
            left={<Icon name="globe" color={c.link} size={22} />}
            right={<Value text={languageOf(language).name} />}
            onPress={() => nav.navigate('Language')}
            chevron
          />
        </Section>
      </Enter>

      <Enter index={2}>
        <Section title={t('Notifications')}>
          {notifications === false ? (
            <Row
              title={t('Turned off on this phone')}
              subtitle={t("Allow ESplit in your phone's settings.")}
              left={<Icon name="bell" color={c.danger} size={22} />}
              onPress={() => Linking.openSettings()}
              chevron
              accessibilityHint={t("Opens ESplit in your phone's settings")}
            />
          ) : null}
          <PrefSwitch
            title={t('New expenses')}
            icon="list"
            value={prefs?.expenses ?? true}
            disabled={!prefs}
            onChange={v => savePrefs({ expenses: v })}
          />
          <PrefSwitch
            title={t('Payments')}
            icon="swap"
            value={prefs?.settlements ?? true}
            disabled={!prefs}
            onChange={v => savePrefs({ settlements: v })}
          />
        </Section>
      </Enter>

      <Enter index={2}>
        <Section title={t('Sync and history')}>
          <Row
            title={t('Waiting to sync')}
            left={<Icon name="cloud" color={c.link} size={22} />}
            right={items.length ? <Tag label={`${items.length}`} tone={items.some(i => i.status === 'failed') ? 'failed' : 'pending'} /> : <Tag label={t('All synced')} tone="muted" />}
            onPress={() => nav.navigate('SyncQueue')}
            chevron
          />
          <Row
            title={t('All activity')}
            left={<Icon name="clock" color={c.link} size={22} />}
            onPress={() => nav.navigate('Activity')}
            chevron
          />
        </Section>
      </Enter>

      <Enter index={3}>
        <Section title={t('Help')}>
          <Row
            title={t('Contact support')}
            subtitle={SUPPORT_EMAIL}
            left={<Icon name="mail" color={c.link} size={22} />}
            onPress={contactSupport}
            chevron
            accessibilityHint={t('Opens your email app')}
          />
        </Section>
      </Enter>

      <Enter index={4}>
        <Section title={t('Legal')}>
          <Row title={t('Privacy Policy')} onPress={() => nav.navigate('Legal', { doc: 'privacy' })} chevron />
          <Row title={t('Terms of Service')} onPress={() => nav.navigate('Legal', { doc: 'terms' })} chevron />
        </Section>
      </Enter>

      <Enter index={5}>
        <Section>
          <Row
            title={t('Sign out')}
            left={<Icon name="logout" color={c.danger} size={22} />}
            titleStyle={{ color: c.danger }}
            onPress={doSignOut}
          />
        </Section>
      </Enter>

      <View style={styles.footer}>
        <Lockup size={22} />
        <Text style={[type.footnote, { color: c.textSecondary }]}>{t('Split Smart. Live Better.')}</Text>
      </View>
    </TabScreen>
  );
}

/** Everything about you: photo, name, phone, email, password, and deleting the account. */
export function ProfileScreen() {
  const c = useColors();
  const { profile, userId, session, refreshProfile, deleteAccount } = useAuth();
  const [name, setName] = useState(profile?.display_name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<null | 'name' | 'phone' | 'email' | 'password'>(null);
  const toast = useToast();
  const phone = useResource('phone', getMyPhone);

  useEffect(() => setName(profile?.display_name ?? ''), [profile?.display_name]);

  const save = async (fields: { display_name?: string }, done: string) => {
    if (!userId || busy) {
      return false;
    }
    setBusy(true);
    setError(null);
    try {
      await updateProfile(userId, fields);
      await refreshProfile();
      toast(done);
      return true;
    } catch (e) {
      setError(toAppError(e).userMessage);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = () => {
    showDialog(
      t('Delete your account?'),
      t("This can't be undone. Your login, email, phone number and photo are removed. Expenses you shared stay in your groups under \"Deleted user\" so everyone's balances stay correct."),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Delete account'),
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteAccount();
            } catch (e) {
              const err = toAppError(e);
              showDialog(
                err.code === 'BALANCE_NOT_SETTLED' ? t('Settle up first') : t("Couldn't delete your account"),
                err.code === 'BALANCE_NOT_SETTLED'
                  ? t('You still owe or are owed money in at least one group. Settle every balance to zero, then try again.')
                  : err.userMessage,
              );
            }
          },
        },
      ],
    );
  };

  const email = session?.user.email ?? '';
  const phoneText = phone.data?.phone_e164 ?? null;
  const toggle = (which: 'name' | 'phone' | 'email' | 'password') => {
    haptic.tap();
    setEditing(e => (e === which ? null : which));
  };

  return (
    <Screen>
      <Enter>
        <ProfileHeader />
      </Enter>
      {error ? <Banner icon="alert" tone="error" text={error} /> : null}

      <Enter index={1}>
        <Section title={t('Account')} footer={t('Your number is never shown to anyone.')}>
          <Row
            title={t('Name')}
            left={<Icon name="person" color={c.link} size={22} />}
            right={<Value text={profile?.display_name ?? ''} />}
            onPress={() => toggle('name')}
            chevron={editing !== 'name'}
            accessibilityLabel={`${t('Name')}, ${profile?.display_name ?? ''}`}
            accessibilityHint={editing === 'name' ? t('Closes the editor') : t('Edit your name')}
          />
          {editing === 'name' ? (
            <View style={styles.editor}>
              <TextField
                label={t('Display name')}
                value={name}
                onChangeText={setName}
                maxLength={80}
                autoFocus
                error={!name.trim() && profile ? t('Enter a name.') : null}
              />
              <View style={styles.editorActions}>
                <View style={styles.flex}>
                  <Button label={t('Cancel')} kind="secondary" onPress={() => { setName(profile?.display_name ?? ''); setEditing(null); }} />
                </View>
                <View style={styles.flex}>
                  <Button
                    label={t('Save')}
                    disabled={!name.trim() || name.trim() === profile?.display_name}
                    busy={busy}
                    onPress={() => save({ display_name: name.trim() }, t('Name saved')).then(ok => ok && setEditing(null))}
                  />
                </View>
              </View>
            </View>
          ) : null}
          <Row
            title={t('Phone number')}
            left={<Icon name="device" color={c.link} size={22} />}
            right={phone.loading && !phone.data ? <Skeleton height={16} width={96} /> : <Value text={phoneText ?? t('Add')} muted={!phoneText} />}
            onPress={() => toggle('phone')}
            chevron={editing !== 'phone'}
            accessibilityLabel={`${t('Phone number')}, ${phoneText ?? t('not added')}`}
            accessibilityHint={editing === 'phone' ? t('Closes the editor') : t('Add or change your number')}
          />
          {editing === 'phone' ? (
            <View style={styles.editor}>
              <PhoneForm
                key={phoneText ?? 'none'}
                initial={phone.data}
                onSaved={p => {
                  phone.refresh();
                  setEditing(null);
                  toast(p ? t('Phone number saved') : t('Phone number removed'));
                }}
              />
            </View>
          ) : null}
          <Row
            title={t('Email')}
            left={<Icon name="mail" color={c.link} size={22} />}
            right={<Value text={email} />}
            onPress={() => toggle('email')}
            chevron={editing !== 'email'}
            accessibilityLabel={`${t('Email')}, ${email}`}
            accessibilityHint={editing === 'email' ? t('Closes the editor') : t('Change the email you sign in with')}
          />
          {editing === 'email' ? (
            <View style={styles.editor}>
              <EmailForm
                currentEmail={email}
                onCancel={() => setEditing(null)}
                onDone={next => {
                  setEditing(null);
                  toast(t('Email changed to {email}', { email: next }));
                }}
              />
            </View>
          ) : null}
          <Row
            title={t('Password')}
            left={<Icon name="lock" color={c.link} size={22} />}
            right={<Value text={t('Change')} muted />}
            onPress={() => toggle('password')}
            chevron={editing !== 'password'}
            accessibilityHint={editing === 'password' ? t('Closes the editor') : t('Change your password')}
          />
          {editing === 'password' ? (
            <View style={styles.editor}>
              <PasswordForm
                onCancel={() => setEditing(null)}
                onDone={() => {
                  setEditing(null);
                  toast(t('Password changed'));
                }}
              />
            </View>
          ) : null}
        </Section>
      </Enter>

      <Enter index={2}>
        <Section footer={t("Settle up in every group first. This can't be undone.")}>
          <Row
            title={t('Delete account')}
            left={<Icon name="alert" color={c.danger} size={22} />}
            titleStyle={{ color: c.danger }}
            onPress={confirmDelete}
            accessibilityHint={t('Asks for confirmation first')}
          />
        </Section>
      </Enter>
    </Screen>
  );
}

/** A row's current value, on the right. */
function Value({ text, muted }: { text: string; muted?: boolean }) {
  const c = useColors();
  return (
    <Text style={[type.callout, styles.value, { color: muted ? c.link : c.textSecondary }, muted && { fontFamily: fonts.semibold }]} numberOfLines={1}>
      {text}
    </Text>
  );
}

/** Your photo, name and email, centred. Tap the photo to add, change or remove it. */
function ProfileHeader() {
  const c = useColors();
  const { profile, userId, session, refreshProfile } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasPhoto = !!profile?.avatar_path;

  const replace = async () => {
    if (!userId) {
      return;
    }
    setError(null);
    const picked = await pickPhoto();
    if (!picked) {
      return;
    }
    if (!picked.ok) {
      setError(picked.message);
      return;
    }
    setBusy(true);
    const old = profile?.avatar_path ?? null;
    try {
      const path = await uploadAvatar(userId, picked.base64);
      try {
        await updateProfile(userId, { avatar_path: path });
      } catch (e) {
        removeAvatar(path); // never attached, so don't leave it behind
        throw e;
      }
      if (old) {
        removeAvatar(old);
      }
      await refreshProfile();
      toast(t('Profile photo updated'));
    } catch (e) {
      setError(toAppError(e).userMessage);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const old = profile?.avatar_path;
    if (!userId || !old) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateProfile(userId, { avatar_path: null });
      removeAvatar(old);
      await refreshProfile();
      toast(t('Profile photo removed'));
    } catch (e) {
      setError(toAppError(e).userMessage);
    } finally {
      setBusy(false);
    }
  };

  const onPhoto = () => {
    if (busy) {
      return;
    }
    haptic.tap();
    if (!hasPhoto) {
      replace();
      return;
    }
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: [t('Choose a new photo'), t('Remove photo'), t('Cancel')], destructiveButtonIndex: 1, cancelButtonIndex: 2 },
        i => (i === 0 ? replace() : i === 1 ? remove() : undefined),
      );
    } else {
      showDialog(t('Profile photo'), undefined, [
        { text: t('Choose a new photo'), onPress: replace },
        { text: t('Remove photo'), style: 'destructive', onPress: remove },
        { text: t('Cancel'), style: 'cancel' },
      ]);
    }
  };

  return (
    <View style={styles.header}>
      <Pressable
        onPress={onPhoto}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={hasPhoto ? t('Profile photo') : t('Add a profile photo')}
        accessibilityHint={hasPhoto ? t('Change or remove your photo') : t('Opens your photo library')}
        accessibilityState={{ busy }}
        style={({ pressed }) => [styles.photoWrap, { opacity: pressed ? 0.85 : 1 }]}>
        <Avatar userId={userId ?? 'me'} name={profile?.display_name ?? '?'} size={96} photo={profile?.avatar_url} />
        {busy ? (
          <View style={[StyleSheet.absoluteFill, styles.photoVeil]}>
            <ActivityIndicator color="#FFFFFF" />
          </View>
        ) : null}
        <View style={[styles.photoBadge, { backgroundColor: c.primary, borderColor: c.background }]}>
          <Icon name="camera" color={c.onPrimary} size={16} />
        </View>
      </Pressable>
      <View style={styles.headerText}>
        <Text style={[type.title2, styles.center, { color: c.textPrimary }]} numberOfLines={1}>
          {profile?.display_name ?? t('You')}
        </Text>
        <Text style={[type.footnote, styles.center, { color: c.textSecondary }]} numberOfLines={1}>
          {session?.user.email ?? ''}
        </Text>
      </View>
      {!hasPhoto && !busy ? (
        <Pressable onPress={onPhoto} accessibilityRole="button" hitSlop={8} style={styles.addLink}>
          <Text style={[type.callout, { color: c.link, fontFamily: fonts.semibold }]}>{t('Add a photo')}</Text>
        </Pressable>
      ) : null}
      {error ? (
        <Text style={[type.footnote, styles.center, { color: c.danger }]} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { alignItems: 'center', gap: space.md, paddingTop: space.sm, paddingBottom: space.xs },
  headerText: { alignItems: 'center', gap: 2, alignSelf: 'stretch' },
  photoWrap: { width: 96, height: 96 },
  photoVeil: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000059', borderRadius: 48 },
  photoBadge: { position: 'absolute', end: -2, bottom: -2, width: 34, height: 34, borderRadius: 17, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  addLink: { minHeight: 32, justifyContent: 'center' },
  center: { textAlign: 'center' },
  editor: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md },
  editorActions: { flexDirection: 'row', gap: space.sm },
  value: { flexShrink: 1, maxWidth: '58%', textAlign: 'right' },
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
    if (returnTo === 'Settings') {
      navigation.popTo('Tabs', { screen: 'Settings', params: { pickedCurrency: cur.code } } as never);
    } else if (returnTo === 'GroupSettings') {
      navigation.popTo('GroupSettings', { groupId: groupId!, pickedCurrency: cur.code });
    } else {
      navigation.popTo('CreateGroup', { pickedCurrency: cur.code });
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: space.lg, paddingBottom: space.sm }}>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={t('Search currencies')}
          placeholderTextColor={c.textSecondary}
          autoCorrect={false}
          accessibilityLabel={t('Search currencies')}
          style={[type.body, { color: c.textPrimary, backgroundColor: c.surface, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, minHeight: 48, paddingHorizontal: space.md }]}
        />
      </View>
      <FlatList
        data={list}
        keyExtractor={x => x.code}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={20}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space['3xl'] }}
        ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.border, marginStart: space.lg }} />}
        ListEmptyComponent={<EmptyState title={t('No match')} body={t('Try a code like PKR or a name like Euro.')} />}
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
        <EmptyState title={t('Everything is synced')} body={t('Nothing waiting.')} />
      </Screen>
    );
  }
  return (
    <Screen>
      {!online ? <Banner icon="offline" text={t("Offline. These sync when you're back.")} /> : null}
      <Section title={t('Waiting to sync')}>
        {items.map(i => {
          const isExpense = i.operation === 'create_expense';
          const title = isExpense && i.operation === 'create_expense' ? i.payload.title : t('Payment');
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
                <Text style={[type.callout, { color: c.danger }]}>{i.last_error ?? t('Could not be saved.')}</Text>
              ) : i.last_error ? (
                <Text style={[type.footnote, { color: c.warning }]}>Will retry: {i.last_error}</Text>
              ) : (
                <Tag label={t('Waiting to sync')} tone="pending" />
              )}
              <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
                <Button label={t('Retry now')} kind="secondary" icon="retry" onPress={() => retry(i.id)} />
                {isExpense && i.status === 'failed' ? (
                  <Button label={t('Edit')} kind="secondary" icon="edit" onPress={() => navigation.navigate('ExpenseForm', { groupId: i.group_id, draftId: i.id })} />
                ) : null}
                <Button
                  label={t('Discard')}
                  kind="destructive"
                  onPress={() =>
                    showDialog(t('Discard this entry?'), t('It has not reached the server and will be deleted from this phone.'), [
                      { text: t('Cancel'), style: 'cancel' },
                      { text: t('Discard'), style: 'destructive', onPress: () => discard(i.id) },
                    ])
                  }
                />
              </View>
            </View>
          );
        })}
      </Section>
      <Button label={t('Sync now')} icon="retry" onPress={syncNow} disabled={!online} />
    </Screen>
  );
}

function PrefSwitch({ title, icon, value, disabled, onChange }: { title: string; icon: IconName; value: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  const c = useColors();
  return (
    <Row
      title={title}
      left={<Icon name={icon} color={c.link} size={22} />}
      right={
        <Switch
          value={value}
          disabled={disabled}
          onValueChange={v => {
            haptic.selection();
            onChange(v);
          }}
          trackColor={{ false: c.surfaceMuted, true: c.primaryFill }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={c.surfaceMuted}
          accessibilityLabel={title}
        />
      }
    />
  );
}
