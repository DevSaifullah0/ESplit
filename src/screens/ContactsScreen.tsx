// Add people to a group from the address book. Contacts already on ESplit are
// marked; everyone gets the group's invite code on WhatsApp, at their own
// number, so only the real owner of a number can use it to join.
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Linking, PermissionsAndroid, Platform, Share, View } from 'react-native';
import Contacts from 'react-native-contacts';
import { useFocusEffect } from '@react-navigation/native';
import { createInvite, getMyPhone, matchContacts, MyPhone } from '../data/api';
import { toAppError } from '../domain/errors';
import { ContactEntry, contactEntries } from '../domain/phone';
import type { ScreenProps } from '../navigation/types';
import {
  Avatar, Banner, Body, Button, EmptyState, ErrorState, Loading, Row, Screen, Section, TextField,
} from '../ui/components';
import { haptic } from '../ui/haptics';
import { Enter } from '../ui/Motion';
import { PhoneForm } from '../ui/PhoneForm';
import { space } from '../theme';
import { useGroup } from './groupData';

type Person = ContactEntry & { onEsplit: boolean };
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

/** The address book as one entry per number, marked if that number is on ESplit. */
async function readPeople(mine: MyPhone): Promise<Person[]> {
  const book = await Contacts.getAllWithoutPhotos();
  const entries = contactEntries(
    book.map(b => ({
      name: b.displayName || [b.givenName, b.familyName].filter(Boolean).join(' '),
      numbers: b.phoneNumbers.map(p => p.number),
    })),
    mine.country_code,
    mine.phone_e164,
  );
  const found = await matchContacts(entries.map(e => e.hash));
  return entries.map(e => ({ ...e, onEsplit: found.has(e.hash) }));
}

export function ContactsScreen({ route }: ScreenProps<'Contacts'>) {
  const { groupId } = route.params;
  const group = useGroup(groupId);
  const [phase, setPhase] = useState<Phase>('loading');
  const [people, setPeople] = useState<Person[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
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
      setPeople(await readPeople(mine));
      setPhase('ready');
    } catch (e) {
      setLoadError(toAppError(e).userMessage);
      setPhase('error');
    }
  }, []);

  // Re-check on return: the user may have allowed access in Settings.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const groupName = group.data?.group.name ?? 'our group';
  const message = (p: Person, code: string) =>
    p.onEsplit
      ? `Join "${groupName}" on ESplit so we can split expenses. In ESplit, tap Join and enter this code:\n\n${code}`
      : `I'm using ESplit to split expenses for "${groupName}". Install ESplit, then tap Join and enter this code:\n\n${code}`;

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

  const shareCode = async () => {
    setActionError(null);
    try {
      if (!token.current) {
        token.current = (await createInvite(groupId)).token;
      }
      await Share.share({ message: `Join "${groupName}" on ESplit. Install ESplit, tap Join and enter this code:\n\n${token.current}` });
    } catch (e) {
      setActionError(toAppError(e).userMessage);
    }
  };

  const { onEsplit, others } = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    const match = (p: Person) =>
      !needle || p.name.toLowerCase().includes(needle) || (digits.length >= 3 && p.e164.includes(digits));
    const shown = people.filter(match);
    return { onEsplit: shown.filter(p => p.onEsplit), others: shown.filter(p => !p.onEsplit) };
  }, [people, q]);

  if (phase === 'loading' || (group.loading && !group.data)) {
    return <Loading label="Reading your contacts" />;
  }
  if (phase === 'error') {
    return <ErrorState message={loadError ?? 'Your contacts could not be loaded.'} onRetry={load} />;
  }
  if (phase === 'denied') {
    return (
      <EmptyState icon="users" title="Allow access to contacts" body="ESplit uses your contacts to show who's already here and to send them an invite. Your contacts aren't uploaded or stored.">
        <Button label="Open Settings" onPress={() => Linking.openSettings()} />
        <Button label="Share invite code instead" kind="plain" icon="share" onPress={shareCode} />
      </EmptyState>
    );
  }
  if (phase === 'needPhone') {
    return (
      <Screen>
        <EmptyState icon="person" title="Add your phone number" body="Your number tells ESplit which country your contacts' numbers are from, and lets friends who have it find you. It's never shown to anyone." />
        <PhoneForm initial={null} onSaved={() => load()} />
      </Screen>
    );
  }

  const row = (p: Person, i: number) => {
    const done = sent.has(p.e164);
    return (
      <Enter key={p.e164} index={i}>
        <Row
          title={p.name}
          subtitle={p.onEsplit ? `On ESplit · ${p.number}` : p.number}
          left={<Avatar userId={p.e164} name={p.name} />}
          right={
            <Button
              compact
              kind={done ? 'plain' : p.onEsplit ? 'primary' : 'secondary'}
              label={done ? 'Sent' : p.onEsplit ? 'Add' : 'Invite'}
              icon={done ? 'check' : undefined}
              busy={busyId === p.e164}
              disabled={busyId !== null}
              onPress={() => send(p)}
            />
          }
          accessibilityLabel={`${p.name}, ${p.onEsplit ? 'on ESplit' : 'not on ESplit yet'}`}
        />
      </Enter>
    );
  };

  return (
    <Screen>
      {actionError ? <Banner icon="alert" tone="error" text={actionError} /> : null}
      <TextField label="Search contacts" icon="search" value={q} onChangeText={setQ} autoCorrect={false} />
      {people.length === 0 ? (
        <EmptyState icon="users" title="No contacts with phone numbers" body="Add people to your phone's contacts, or share the invite code another way.">
          <Button label="Share invite code" icon="share" onPress={shareCode} />
        </EmptyState>
      ) : (
        <>
          <Section
            title={`On ESplit · ${onEsplit.length}`}
            footer="Add sends them this group's invite code on WhatsApp. They join with it, so only the person who owns that number can get in.">
            {onEsplit.length ? onEsplit.map(row) : [<Row key="none" title={q ? 'No matches' : 'None of your contacts yet'} />]}
          </Section>
          <Section
            title="Invite to ESplit"
            footer={others.length > SHOWN ? `Showing ${SHOWN} of ${others.length}. Search to find someone.` : 'Invite sends them a WhatsApp message with the code to join after installing ESplit.'}>
            {others.length ? others.slice(0, SHOWN).map(row) : [<Row key="none" title="No matches" />]}
          </Section>
          <View style={{ gap: space.sm }}>
            <Body secondary>Not in your contacts?</Body>
            <Button label="Share invite code" kind="secondary" icon="share" onPress={shareCode} />
          </View>
        </>
      )}
    </Screen>
  );
}
