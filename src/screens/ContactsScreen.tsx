// Add people to a group from the address book. Contacts already on ESplit are
// added straight in, one with Add or several at once by selecting them; each
// shows their ESplit name so you can see it's really them (numbers aren't
// verified). Everyone else, and numbers claimed by more than one account, get
// the group's invite code on WhatsApp, which only the real owner can use.
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Linking, PermissionsAndroid, Platform, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Contacts from 'react-native-contacts';
import { useFocusEffect } from '@react-navigation/native';
import { addContactsToGroup, ContactMatch, contactMatches, createInvite, getMyPhone, MyPhone } from '../data/api';
import { toAppError } from '../domain/errors';
import { ContactEntry, contactEntries } from '../domain/phone';
import type { ScreenProps } from '../navigation/types';
import { invalidate } from '../state/invalidate';
import {
  Avatar, Banner, Body, Button, Check, EmptyState, ErrorState, Loading, Row, Screen, Section, Tag, TextField,
} from '../ui/components';
import { useToast } from '../ui/Toast';
import { haptic } from '../ui/haptics';
import { Enter } from '../ui/Motion';
import { PhoneForm } from '../ui/PhoneForm';
import { radius, shadows, space, useColors } from '../theme';
import { useGroup } from './groupData';
import { t, tn } from '../i18n';

type Person = ContactEntry & { match: ContactMatch | null };

/** On ESplit under one account and not in the group yet: can be added directly. */
const addable = (p: Person) => !!p.match && !p.match.ambiguous && !p.match.in_group;
type Phase = 'loading' | 'denied' | 'needPhone' | 'ready' | 'error';

/** Rows rendered at once in the long "invite" list; search narrows it. */
const SHOWN = 150;

async function askPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CONTACTS);
    return r === PermissionsAndroid.RESULTS.GRANTED;
  }
  const now = await Contacts.checkPermission();
  if (now === 'authorized' || now === 'limited') {
    return true;
  }
  if (now === 'denied') {
    return false;
  }
  const asked = await Contacts.requestPermission();
  return asked === 'authorized' || asked === 'limited';
}

/** The address book as one entry per number, with who's on ESplit as seen from this group. */
async function readPeople(groupId: string, mine: MyPhone): Promise<Person[]> {
  const book = await Contacts.getAllWithoutPhotos();
  const entries = contactEntries(
    book.map(b => ({
      name: b.displayName || [b.givenName, b.familyName].filter(Boolean).join(' '),
      numbers: b.phoneNumbers.map(p => p.number),
    })),
    mine.country_code,
    mine.phone_e164,
  );
  const found = await contactMatches(groupId, entries.map(e => e.hash));
  return entries.map(e => ({ ...e, match: found.get(e.hash) ?? null }));
}

export function ContactsScreen({ route }: ScreenProps<'Contacts'>) {
  const { groupId } = route.params;
  const c = useColors();
  const bottom = useSafeAreaInsets().bottom;
  const toast = useToast();
  const group = useGroup(groupId);
  const [phase, setPhase] = useState<Phase>('loading');
  const [people, setPeople] = useState<Person[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const token = useRef<string | null>(null);

  const load = useCallback(async () => {
    setPhase('loading');
    setLoadError(null);
    try {
      if (!(await askPermission())) {
        setPhase('denied');
        return;
      }
      const mine = await getMyPhone();
      if (!mine) {
        setPhase('needPhone');
        return;
      }
      setPeople(await readPeople(groupId, mine));
      setPhase('ready');
    } catch (e) {
      setLoadError(toAppError(e).userMessage);
      setPhase('error');
    }
  }, [groupId]);

  // Re-check on return: the user may have allowed access in Settings.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const groupName = group.data?.group.name ?? t('our group');
  const message = (p: Person, code: string) =>
    p.match
      ? `${t('Join "{group}" on ESplit so we can split expenses. In ESplit, tap Join and enter this code:', { group: groupName })}\n\n${code}`
      : `${t("I'm using ESplit to split expenses for \"{group}\". Install ESplit, then tap Join and enter this code:", { group: groupName })}\n\n${code}`;

  const send = async (p: Person) => {
    setBusyId(p.e164);
    setActionError(null);
    try {
      if (!token.current) {
        token.current = (await createInvite(groupId)).token;
      }
      haptic.tap();
      // wa.me opens WhatsApp at that number (or the browser if it isn't installed).
      await Linking.openURL(`https://wa.me/${p.e164.slice(1)}?text=${encodeURIComponent(message(p, token.current))}`);
      setSent(prev => new Set(prev).add(p.e164));
    } catch (e) {
      setActionError(toAppError(e).userMessage);
    } finally {
      setBusyId(null);
    }
  };

  /** Adds these people straight into the group. */
  const add = async (list: Person[]) => {
    setAdding(true);
    setActionError(null);
    try {
      const { added } = await addContactsToGroup(groupId, list.map(p => p.hash));
      const done = new Set(list.map(p => p.hash));
      setPeople(prev => prev.map(p => (done.has(p.hash) && p.match ? { ...p, match: { ...p.match, in_group: true } } : p)));
      setSelected(new Set());
      invalidate(`group:${groupId}`);
      invalidate('groups');
      haptic.success();
      if (added.length === 0) {
        toast(t('Already in the group'));
      } else {
        toast(
          added.length === 1 && list.length === 1
            ? t('Added {name} to {group}', { name: list[0].match?.name ?? list[0].name, group: groupName })
            : tn(added.length, 'Added {count} person to {group}', 'Added {count} people to {group}', { group: groupName }),
        );
      }
    } catch (e) {
      setActionError(toAppError(e).userMessage);
    } finally {
      setAdding(false);
    }
  };

  const toggle = (p: Person) => {
    haptic.selection();
    setSelected(prev => {
      const next = new Set(prev);
      next.has(p.hash) ? next.delete(p.hash) : next.add(p.hash);
      return next;
    });
  };

  const shareCode = async () => {
    setActionError(null);
    try {
      if (!token.current) {
        token.current = (await createInvite(groupId)).token;
      }
      await Share.share({ message: `${t('Join "{group}" on ESplit. Install ESplit, tap Join and enter this code:', { group: groupName })}\n\n${token.current}` });
    } catch (e) {
      setActionError(toAppError(e).userMessage);
    }
  };

  const { onEsplit, others } = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    const match = (p: Person) =>
      !needle ||
      p.name.toLowerCase().includes(needle) ||
      !!p.match?.name?.toLowerCase().includes(needle) ||
      (digits.length >= 3 && p.e164.includes(digits));
    const shown = people.filter(match);
    // Addable first, then those already in the group.
    const rank = (p: Person) => (addable(p) ? 0 : p.match?.in_group ? 2 : 1);
    return {
      onEsplit: shown.filter(p => p.match).sort((a, b) => rank(a) - rank(b)),
      others: shown.filter(p => !p.match),
    };
  }, [people, q]);
  // With more than one person to add, pick several and add them together.
  const multi = people.filter(addable).length > 1;
  const chosen = people.filter(p => selected.has(p.hash) && addable(p));

  if (phase === 'loading' || (group.loading && !group.data)) {
    return <Loading label={t('Reading your contacts')} />;
  }
  if (phase === 'error') {
    return <ErrorState message={loadError ?? t('Your contacts could not be loaded.')} onRetry={load} />;
  }
  if (phase === 'denied') {
    return (
      <EmptyState icon="users" title={t('Allow access to contacts')} body={t('To find friends on ESplit. Contacts are never uploaded.')}>
        <Button label={t('Open Settings')} onPress={() => Linking.openSettings()} />
        <Button label={t('Share invite code instead')} kind="plain" icon="share" onPress={shareCode} />
      </EmptyState>
    );
  }
  if (phase === 'needPhone') {
    return (
      <Screen>
        <EmptyState icon="person" title={t('Add your phone number')} body={t("Lets friends find you. It's never shown to anyone.")} />
        <PhoneForm initial={null} onSaved={() => load()} />
      </Screen>
    );
  }

  /** Someone on ESplit: add directly (or select), already in, or invite when the number is shared. */
  const memberRow = (p: Person, i: number) => {
    const m = p.match!;
    const subtitle = m.ambiguous
      ? `${p.number} · ${t('used by more than one account, invite instead')}`
      : `${t('On ESplit as {name}', { name: m.name ?? '' })} · ${p.number}`;
    if (m.in_group) {
      return (
        <Enter key={p.e164} index={i}>
          <Row title={p.name} subtitle={subtitle} left={<Avatar userId={p.e164} name={p.name} />} right={<Tag label={t('In group')} tone="muted" />}
            accessibilityLabel={`${p.name}, ${t('On ESplit as {name}', { name: m.name ?? '' })}, ${t('already in the group')}`} />
        </Enter>
      );
    }
    if (m.ambiguous) {
      return inviteRow(p, i, subtitle);
    }
    if (multi) {
      const on = selected.has(p.hash);
      return (
        <Enter key={p.e164} index={i}>
          <Row
            title={p.name}
            subtitle={subtitle}
            left={<Avatar userId={p.e164} name={p.name} />}
            right={<Check on={on} color={c.link} />}
            onPress={() => toggle(p)}
            checked={on}
            accessibilityLabel={`${p.name}, ${t('On ESplit as {name}', { name: m.name ?? '' })}`}
          />
        </Enter>
      );
    }
    return (
      <Enter key={p.e164} index={i}>
        <Row
          title={p.name}
          subtitle={subtitle}
          left={<Avatar userId={p.e164} name={p.name} />}
          right={<Button compact label={t('Add')} busy={adding} disabled={adding} onPress={() => add([p])} />}
          accessibilityLabel={`${p.name}, ${t('On ESplit as {name}', { name: m.name ?? '' })}`}
        />
      </Enter>
    );
  };

  /** Not on ESplit (or a shared number): send the invite code on WhatsApp. */
  const inviteRow = (p: Person, i: number, subtitle = p.number) => {
    const done = sent.has(p.e164);
    return (
      <Enter key={p.e164} index={i}>
        <Row
          title={p.name}
          subtitle={subtitle}
          left={<Avatar userId={p.e164} name={p.name} />}
          right={
            <Button
              compact
              kind={done ? 'plain' : 'secondary'}
              label={done ? t('Sent') : t('Invite')}
              icon={done ? 'check' : undefined}
              busy={busyId === p.e164}
              disabled={busyId !== null}
              onPress={() => send(p)}
            />
          }
          accessibilityLabel={`${p.name}, ${p.match ? t('number used by more than one ESplit account') : t('not on ESplit yet')}`}
        />
      </Enter>
    );
  };

  const allChosen = multi && chosen.length === people.filter(addable).length;
  const selectAll = () => {
    haptic.selection();
    setSelected(allChosen ? new Set() : new Set(people.filter(addable).map(p => p.hash)));
  };

  return (
    <View style={styles.flex}>
      <Screen contentStyle={chosen.length ? { paddingBottom: 120 + bottom } : undefined}>
        {actionError ? <Banner icon="alert" tone="error" text={actionError} /> : null}
        <TextField label={t('Search contacts')} icon="search" value={q} onChangeText={setQ} autoCorrect={false} />
        {people.length === 0 ? (
          <EmptyState icon="users" title={t('No contacts with phone numbers')} body={t('Share the invite code instead.')}>
            <Button label={t('Share invite code')} icon="share" onPress={shareCode} />
          </EmptyState>
        ) : (
          <>
            <Section
              title={`${t('On ESplit')} · ${onEsplit.length}`}
              action={multi ? (allChosen ? t('Clear') : t('Select all')) : undefined}
              onAction={multi ? selectAll : undefined}
              footer={t('Check the ESplit name is who you expect.')}>
              {onEsplit.length ? onEsplit.map(memberRow) : [<Row key="none" title={q ? t('No matches') : t('None of your contacts yet')} />]}
            </Section>
            <Section
              title={t('Invite to ESplit')}
              footer={others.length > SHOWN ? t('Showing {shown} of {total}. Search to find someone.', { shown: SHOWN, total: others.length }) : undefined}>
              {others.length ? others.slice(0, SHOWN).map((p, i) => inviteRow(p, i)) : [<Row key="none" title={t('No matches')} />]}
            </Section>
            <View style={{ gap: space.sm }}>
              <Body secondary>{t('Not in your contacts?')}</Body>
              <Button label={t('Share invite code')} kind="secondary" icon="share" onPress={shareCode} />
            </View>
          </>
        )}
      </Screen>
      {chosen.length ? (
        <View style={[styles.bar, shadows.md, { backgroundColor: c.surface, borderColor: c.border, shadowColor: c.shadow, paddingBottom: space.md + bottom }]}>
          <Button
            label={chosen.length === 1 ? t('Add {name} to group', { name: chosen[0].match?.name ?? chosen[0].name }) : t('Add {count} people to group', { count: chosen.length })}
            icon="plus"
            busy={adding}
            disabled={adding}
            onPress={() => add(chosen)}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
});
