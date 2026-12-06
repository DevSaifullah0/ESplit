// The user's own phone number: country calling code + number. Used for
// contact matching only; it's stored privately and never shown to others.
import React, { useMemo, useState } from 'react';
import { FlatList, Keyboard, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { MyPhone, setMyPhone } from '../data/api';
import { COUNTRIES, Country, countryByIso, countryForDial, flag } from '../domain/countries';
import { toAppError } from '../domain/errors';
import { normalizePhone } from '../domain/phone';
import { fonts, minTouch, radius, space, type, useColors } from '../theme';
import { Banner, Button, EmptyState, TextField } from './components';
import { haptic } from './haptics';
import { Icon } from './Icon';
import { useDirection } from '../i18n';
import { t } from '../i18n/t';

export function PhoneForm({ initial, onSaved }: { initial: MyPhone | null; onSaved: (phone: MyPhone | null) => void }) {
  const c = useColors();
  const [country, setCountry] = useState<Country>(
    () => (initial && countryForDial(initial.country_code)) || countryByIso('PK')!,
  );
  const [number, setNumber] = useState(initial ? initial.phone_e164.slice(initial.country_code.length) : '');
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const code = country.dial;
  const normalized = number.trim() ? normalizePhone(number, code) : null;
  // The server only accepts a number that starts with the chosen code.
  const e164 = normalized?.startsWith(code) ? normalized : null;
  const unchanged = !!initial && e164 === initial.phone_e164;

  const submit = async (phone: MyPhone | null) => {
    setBusy(true);
    setError(null);
    try {
      await setMyPhone(phone?.country_code ?? '', phone?.phone_e164 ?? '');
      onSaved(phone);
    } catch (e) {
      setError(toAppError(e).userMessage);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      {error ? <Banner icon="alert" tone="error" text={error} /> : null}
      <View style={styles.row}>
        <View style={styles.codeWrap}>
          <Text style={[type.label, { color: c.textSecondary }]}>{t('Country')}</Text>
          <Pressable
            onPress={() => {
              // A focused number field fights the sheet for first responder and
              // cancels its presentation, so let go of the keyboard first.
              Keyboard.dismiss();
              setPicking(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={`${t('Country code')}, ${country.name} ${code}`}
            accessibilityHint={t('Opens the list of countries')}
            style={({ pressed }) => [styles.code, { backgroundColor: c.surface, borderColor: c.border, opacity: pressed ? 0.7 : 1 }]}>
            <Text style={styles.flag}>{flag(country.iso)}</Text>
            <Text style={[type.body, { color: c.textPrimary, fontFamily: fonts.semibold }]}>{code}</Text>
            <View style={styles.down}>
              <Icon name="chevron" color={c.textSecondary} size={16} />
            </View>
          </Pressable>
        </View>
        <View style={styles.flex}>
          <TextField
            label={t('Phone number')}
            value={number}
            onChangeText={setNumber}
            placeholder="000 0000000"
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            error={number.trim() && !e164 ? t('Check the number.') : null}
          />
        </View>
      </View>
      <Button
        label={initial ? t('Save number') : t('Add number')}
        kind="secondary"
        disabled={!e164 || unchanged}
        busy={busy}
        onPress={() => e164 && submit({ country_code: code, phone_e164: e164 })}
      />
      {initial ? <Button label={t('Remove number')} kind="plain" disabled={busy} onPress={() => submit(null)} /> : null}
      <CountryPicker
        visible={picking}
        selected={country.iso}
        onClose={() => setPicking(false)}
        onPick={picked => {
          haptic.selection();
          setCountry(picked);
          setPicking(false);
        }}
      />
    </View>
  );
}

function CountryPicker({ visible, selected, onClose, onPick }: {
  visible: boolean;
  selected: string;
  onClose: () => void;
  onPick: (country: Country) => void;
}) {
  const c = useColors();
  const direction = useDirection();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const digits = s.replace(/\D/g, '');
    if (!s) {
      return COUNTRIES;
    }
    return COUNTRIES.filter(x =>
      x.name.toLowerCase().includes(s) || x.iso.toLowerCase() === s || (digits && x.dial.slice(1).startsWith(digits)),
    );
  }, [q]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onDismiss={() => setQ('')}>
      <View style={[styles.sheet, { backgroundColor: c.background, direction }]}>
        <View style={styles.sheetHead}>
          <Text style={[type.headline, { color: c.textPrimary }]} accessibilityRole="header">{t('Country code')}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('Close')} hitSlop={10}>
            <Icon name="close" color={c.textSecondary} size={22} />
          </Pressable>
        </View>
        <View style={styles.searchWrap}>
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder={t('Search country or code')}
            placeholderTextColor={c.textSecondary}
            autoCorrect={false}
            accessibilityLabel={t('Search countries')}
            style={[type.body, styles.search, { color: c.textPrimary, backgroundColor: c.surface, borderColor: c.border }]}
          />
        </View>
        <FlatList
          data={list}
          keyExtractor={x => x.iso}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={20}
          contentContainerStyle={styles.listPad}
          ItemSeparatorComponent={Separator}
          ListEmptyComponent={<EmptyState title={t('No match')} body={t('Try a country name like Pakistan or a code like 92.')} />}
          renderItem={({ item }) => {
            const on = item.iso === selected;
            return (
              <Pressable
                onPress={() => onPick(item)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${item.name}, ${item.dial}`}
                style={[styles.item, { backgroundColor: c.surface }]}>
                <Text style={styles.flag}>{flag(item.iso)}</Text>
                <Text style={[type.body, styles.flex, { color: c.textPrimary }]} numberOfLines={1}>{item.name}</Text>
                <Text style={[type.callout, { color: c.textSecondary, fontFamily: fonts.semibold }]}>{item.dial}</Text>
                <View style={styles.checkSlot}>{on ? <Icon name="check" color={c.link} size={20} /> : null}</View>
              </Pressable>
            );
          }}
        />
      </View>
    </Modal>
  );
}

function Separator() {
  return <View style={[styles.sep, { backgroundColor: useColors().border }]} />;
}

const styles = StyleSheet.create({
  wrap: { gap: space.md },
  row: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  codeWrap: { gap: space.xs + 2 },
  code: {
    flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, borderWidth: 1, borderRadius: radius.md,
    paddingHorizontal: space.md, minHeight: 54,
  },
  flag: { fontSize: 20 },
  down: { transform: [{ rotate: '90deg' }] },
  flex: { flex: 1 },
  sheet: { flex: 1 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: space.lg, paddingBottom: space.sm },
  searchWrap: { paddingHorizontal: space.lg, paddingBottom: space.sm },
  search: { borderRadius: radius.md, borderWidth: 1, minHeight: 48, paddingHorizontal: space.md },
  listPad: { paddingHorizontal: space.lg, paddingBottom: space['3xl'] },
  sep: { height: 1, marginStart: space.lg },
  item: { minHeight: minTouch + 8, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg },
  checkSlot: { width: 20 },
});
