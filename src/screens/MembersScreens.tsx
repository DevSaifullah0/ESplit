import React, { useEffect, useState } from 'react';
import { ActionSheetIOS, Alert, Platform, Share, Text, View } from 'react-native';
import {
  archiveGroup, createInvite, fetchActiveInvites, leaveGroup, Member, removeMember, revokeInvite, setMemberRole, updateGroup,
} from '../data/api';
import { toAppError } from '../domain/errors';
import { toMinor } from '../domain/money';
import type { ScreenProps } from '../navigation/types';
import { useUnsavedChanges } from '../navigation/useUnsavedChanges';
import { useSync } from '../state/sync';
import { useToast } from '../ui/Toast';
import { useAuth } from '../state/auth';
import { invalidate } from '../state/invalidate';
import { useResource } from '../state/useResource';
import { Banner, Button, describeNet, ErrorState, Loading, Avatar, Row, Screen, Section, Tag, TextField } from '../ui/components';
import { space, type, useColors } from '../theme';
import { GroupAppearance } from './GroupAppearance';
import { CurrencyField } from './GroupsScreens';
import { formatDay, useGroup } from './groupData';

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(toAppError(e).userMessage);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function confirm(title: string, message: string, action: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);
}

export function MembersScreen({ navigation, route }: ScreenProps<'Members'>) {
  const { groupId } = route.params;
  const c = useColors();
  const { userId } = useAuth();
  const { data, loading, error, refresh } = useGroup(groupId);
  const amAdmin = !!data?.members.find(m => m.user_id === userId && m.status === 'active' && m.role === 'admin');
  const archived = !!data?.group.archived_at;
  const invites = useResource(`group:${groupId}:invites`, () => (amAdmin ? fetchActiveInvites(groupId) : Promise.resolve([])));
  const { busy, error: actionError, run } = useAction();
  const { items } = useSync();
  const toast = useToast();

  useEffect(() => {
    if (amAdmin) {
      invites.refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amAdmin]);

  if (loading && !data) {
    return <Loading label="Loading members" />;
  }
  if (!data) {
    return <ErrorState message={error?.userMessage ?? 'This group could not be loaded.'} onRetry={refresh} secondaryLabel="Go back" onSecondary={() => navigation.goBack()} />;
  }

  const active = data.members.filter(m => m.status === 'active');
  // Same rule as the server's has_open_balance: any non-zero balance, in any currency.
  const openBalance = (id: string) => {
    const b = data.balances.find(x => x.user_id === id && toMinor(x.net_minor) !== 0n);
    return b ? { net: toMinor(b.net_minor), currency: b.currency } : null;
  };
  const admins = active.filter(m => m.role === 'admin');
  const departed = data.members.filter(m => m.status === 'left');
  const after = () => {
    invalidate(`group:${groupId}`);
    invalidate('groups');
  };

  const manage = (m: Member) => {
    const name = m.profile?.display_name ?? 'this member';
    const roleAction = m.role === 'admin' ? 'Remove admin rights' : 'Make admin';
    const doRole = () =>
      run(async () => {
        await setMemberRole(groupId, m.user_id, m.role === 'admin' ? 'member' : 'admin');
        after();
        toast(m.role === 'admin' ? `${name} is no longer an admin` : `${name} is now an admin`);
      });
    const doRemove = () => {
      const open = openBalance(m.user_id);
      if (open) {
        // Mirrors the server rule so the admin learns why before trying.
        Alert.alert(
          `${name} isn't settled up`,
          `${name} ${describeNet(open.net, open.currency, false).text.replace(/^./, ch => ch.toLowerCase())}. Members can only be removed once their balance is zero. Record the payments that settle it first.`,
          [
            { text: 'OK', style: 'cancel' },
            { text: 'Settle up', onPress: () => navigation.navigate('SettleUp', { groupId }) },
          ],
        );
        return;
      }
      confirm(`Remove ${name}?`, 'They lose access to the group. Their past expenses and payments stay in the history.', 'Remove', () =>
        run(async () => {
          await removeMember(groupId, m.user_id);
          after();
          toast(`${name} was removed`);
        }),
      );
    };
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: [roleAction, 'Remove from group', 'Cancel'], destructiveButtonIndex: 1, cancelButtonIndex: 2, title: name },
        i => (i === 0 ? doRole() : i === 1 ? doRemove() : undefined),
      );
    } else {
      Alert.alert(name, undefined, [
        { text: roleAction, onPress: doRole },
        { text: 'Remove from group', style: 'destructive', onPress: doRemove },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  };

  const leave = () => {
    const mine = openBalance(userId ?? '');
    if (mine) {
      Alert.alert(
        'Settle up before leaving',
        `${describeNet(mine.net, mine.currency, true).text}. You can leave once your balance in this group is zero.`,
        [
          { text: 'OK', style: 'cancel' },
          { text: 'Settle up', onPress: () => navigation.navigate('SettleUp', { groupId }) },
        ],
      );
      return;
    }
    if (amAdmin && admins.length === 1 && active.length > 1) {
      Alert.alert('Choose another admin first', "You're the only admin. Make someone else an admin, then you can leave.");
      return;
    }
    const waiting = items.filter(i => i.group_id === groupId).length;
    confirm(
      'Leave this group?',
      `You'll lose access to it. Your history stays in the group.${waiting ? `\n\n${waiting} ${waiting === 1 ? 'entry' : 'entries'} you added here ${waiting === 1 ? 'is' : 'are'} still waiting to sync and will fail once you leave.` : ''}`,
      'Leave',
      () =>
        run(async () => {
          await leaveGroup(groupId);
          invalidate('groups');
          invalidate('activity');
          toast(`You left ${data.group.name}`);
          navigation.popToTop();
        }),
    );
  };

  const shareInvite = (token: string) =>
    Share.share({
      message: `Join "${data.group.name}" on ESplit. Open ESplit, tap Join, and paste this code:\n\n${token}`,
    });

  return (
    <Screen>
      {actionError ? <Banner icon="alert" tone="error" text={actionError} /> : null}
      <Section title={`Members · ${active.length}`}>
        {active.map(m => {
          const name = m.profile?.display_name ?? 'Member';
          const canManage = amAdmin && !archived && m.user_id !== userId;
          return (
            <Row
              key={m.user_id}
              title={`${name}${m.user_id === userId ? ' (you)' : ''}`}
              subtitle={m.joined_at ? `Joined ${formatDay(m.joined_at)}` : undefined}
              left={<Avatar userId={m.user_id} name={name} photo={m.profile?.avatar_url} />}
              right={m.role === 'admin' ? <Tag label="Admin" tone="admin" /> : undefined}
              onPress={canManage ? () => manage(m) : undefined}
              chevron={canManage}
              accessibilityLabel={`${name}${m.role === 'admin' ? ', admin' : ''}`}
              accessibilityHint={canManage ? 'Change role or remove' : undefined}
            />
          );
        })}
      </Section>

      {!archived ? (
        <Button label="Add from contacts" icon="users" onPress={() => navigation.navigate('Contacts', { groupId })} />
      ) : null}

      {amAdmin && !archived ? (
        <Section title="Invite people" footer="Anyone with an active code can join for 7 days. Revoke a code if it was shared by mistake.">
          {(invites.data ?? []).map(inv => (
            <Row
              key={inv.id}
              title={`Code …${inv.token.slice(-6)}`}
              subtitle={`Expires ${formatDay(inv.expires_at)}`}
              onPress={() =>
                Alert.alert('Invite code', undefined, [
                  { text: 'Share', onPress: () => shareInvite(inv.token) },
                  {
                    text: 'Revoke',
                    style: 'destructive',
                    onPress: () =>
                      run(async () => {
                        await revokeInvite(inv.id);
                        await invites.refresh();
                        toast('Invite code revoked');
                      }),
                  },
                  { text: 'Cancel', style: 'cancel' },
                ])
              }
              chevron
            />
          ))}
          <View style={{ padding: space.lg }}>
            <Button
              label="Create invite code"
              icon="share"
              busy={busy}
              onPress={() => run(async () => { const inv = await createInvite(groupId); await invites.refresh(); await shareInvite(inv.token); })}
            />
          </View>
        </Section>
      ) : !archived ? (
        <Section title="Invite people" footer="Anyone with the code can join for 7 days.">
          <View style={{ padding: space.lg }}>
            <Button
              label="Share invite code"
              kind="secondary"
              icon="share"
              busy={busy}
              onPress={() => run(async () => { const inv = await createInvite(groupId); await shareInvite(inv.token); })}
            />
          </View>
        </Section>
      ) : null}

      {departed.length ? (
        <Section title="Former members">
          {departed.map(m => (
            <Row key={m.user_id} title={m.profile?.display_name ?? 'Former member'} left={<Avatar userId={m.user_id} name={m.profile?.display_name ?? '?'} departed />} titleStyle={{ color: c.textSecondary }} />
          ))}
        </Section>
      ) : null}

      <Button label="Leave group" kind="destructive" busy={busy} onPress={leave} />
      <Text style={[type.footnote, { color: c.textSecondary }]}>Your history stays in the group after you leave.</Text>
    </Screen>
  );
}

export function GroupSettingsScreen({ navigation, route }: ScreenProps<'GroupSettings'>) {
  const { groupId } = route.params;
  const { userId } = useAuth();
  const { data, loading, error, refresh } = useGroup(groupId);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [init, setInit] = useState(false);
  const { busy, error: actionError, run } = useAction();
  const toast = useToast();
  const dirty =
    init &&
    !!data &&
    (name.trim() !== data.group.name || (description.trim() || null) !== data.group.description || currency !== data.group.base_currency);
  const leave = useUnsavedChanges(dirty, "Your changes to this group haven't been saved.");

  useEffect(() => {
    if (data && !init) {
      setName(data.group.name);
      setDescription(data.group.description ?? '');
      setCurrency(data.group.base_currency);
      setInit(true);
    }
  }, [data, init]);
  useEffect(() => {
    if (route.params.pickedCurrency) {
      setCurrency(route.params.pickedCurrency);
    }
  }, [route.params.pickedCurrency]);

  if (loading && !data) {
    return <Loading label="Loading group" />;
  }
  if (!data) {
    return <ErrorState message={error?.userMessage ?? 'This group could not be loaded.'} onRetry={refresh} secondaryLabel="Go back" onSecondary={() => navigation.goBack()} />;
  }
  const amAdmin = !!data.members.find(m => m.user_id === userId && m.status === 'active' && m.role === 'admin');
  const archived = !!data.group.archived_at;
  const moneyRecorded = data.expenses.length > 0 || data.settlements.length > 0;
  const editable = amAdmin && !archived;
  const nameError = !name.trim() ? 'Enter a group name.' : null;

  return (
    <Screen>
      {actionError ? <Banner icon="alert" tone="error" text={actionError} /> : null}
      {!amAdmin ? <Banner icon="alert" text="Only group admins can change these settings." /> : null}
      <GroupAppearance group={data.group} editable={editable} />
      <TextField label="Group name" value={name} onChangeText={setName} editable={editable} maxLength={100} error={editable ? nameError : null} />
      <TextField label="Description" value={description} onChangeText={setDescription} editable={editable} multiline maxLength={500} />
      <CurrencyField
        value={currency}
        disabled={!editable || moneyRecorded}
        onPress={() => navigation.navigate('CurrencyPicker', { selected: currency, returnTo: 'GroupSettings', groupId })}
        helper={moneyRecorded ? "Locked: expenses or payments are recorded, and ESplit doesn't convert currencies." : undefined}
      />
      {editable ? (
        <Button
          label="Save changes"
          disabled={!dirty || !!nameError}
          busy={busy}
          onPress={() =>
            run(async () => {
              await updateGroup(groupId, name.trim(), description.trim() || null, currency);
              invalidate(`group:${groupId}`);
              invalidate('groups');
              toast('Group updated');
              leave(() => navigation.goBack());
            })
          }
        />
      ) : null}
      {editable ? (
        <Section title="Danger zone" footer="Archiving makes the group read-only for everyone and revokes its invite codes. History is kept.">
          <View style={{ padding: space.lg }}>
            <Button
              label="Archive group"
              kind="destructive"
              onPress={() =>
                confirm('Archive this group?', 'Nobody will be able to add expenses or payments. This cannot be undone in the app.', 'Archive', () =>
                  run(async () => {
                    await archiveGroup(groupId);
                    invalidate(`group:${groupId}`);
                    invalidate('groups');
                    toast('Group archived');
                    leave(() => navigation.goBack());
                  }),
                )
              }
            />
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}
