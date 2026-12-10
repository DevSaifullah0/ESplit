import React, { useEffect, useState } from 'react';
import { ActionSheetIOS, Platform, Share, Switch, Text, View } from 'react-native';
import {
  archiveGroup, unarchiveGroup, createInvite, fetchActiveInvites, getNotificationPrefs, leaveGroup, Member, removeMember, revokeInvite, setGroupMuted, setMemberRole, updateGroup,
} from '../data/api';
import { toAppError } from '../domain/errors';
import { inviteLink } from '../domain/invite';
import { toMinor } from '../domain/money';
import type { ScreenProps } from '../navigation/types';
import { useUnsavedChanges } from '../navigation/useUnsavedChanges';
import { useSync } from '../state/sync';
import { useToast } from '../ui/Toast';
import { PREMIUM_ENABLED } from '../config/premium';
import { GroupPremiumSection } from '../ui/GroupPremiumSection';
import { useAuth } from '../state/auth';
import { invalidate } from '../state/invalidate';
import { useResource } from '../state/useResource';
import { Banner, Button, describeNet, ErrorState, Loading, Avatar, Row, Screen, Section, Tag, TextField } from '../ui/components';
import { space, type, useColors } from '../theme';
import { GroupAppearance } from './GroupAppearance';
import { CurrencyField } from './GroupsScreens';
import { formatDay, useGroup } from './groupData';
import { showDialog } from '../ui/Dialog';
import { t, tn } from '../i18n';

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

function confirm(title: string, message: string, action: string, onConfirm: () => void, style: 'destructive' | 'default' = 'destructive') {
  showDialog(title, message, [
    { text: t('Cancel'), style: 'cancel' },
    { text: action, style, onPress: onConfirm },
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
    return <Loading label={t('Loading members')} />;
  }
  if (!data) {
    return <ErrorState message={error?.userMessage ?? t('This group could not be loaded.')} onRetry={refresh} secondaryLabel={t('Go back')} onSecondary={() => navigation.goBack()} />;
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
    const name = m.profile?.display_name ?? t('this member');
    const roleAction = m.role === 'admin' ? t('Remove admin rights') : t('Make admin');
    const doRole = () =>
      run(async () => {
        await setMemberRole(groupId, m.user_id, m.role === 'admin' ? 'member' : 'admin');
        after();
        toast(m.role === 'admin' ? t('{name} is no longer an admin', { name }) : t('{name} is now an admin', { name }));
      });
    const doRemove = () => {
      const open = openBalance(m.user_id);
      if (open) {
        // Mirrors the server rule so the admin learns why before trying.
        showDialog(
          t("{name} isn't settled up", { name }),
          `${name}: ${describeNet(open.net, open.currency, false).text}. ${t('Members can only be removed once their balance is zero. Record the payments that settle it first.')}`,
          [
            { text: t('OK'), style: 'cancel' },
            { text: t('Settle up'), onPress: () => navigation.navigate('SettleUp', { groupId }) },
          ],
        );
        return;
      }
      confirm(t('Remove {name}?', { name }), t('They lose access to the group. Their past expenses and payments stay in the history.'), t('Remove'), () =>
        run(async () => {
          await removeMember(groupId, m.user_id);
          after();
          toast(t('{name} was removed', { name }));
        }),
      );
    };
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: [roleAction, t('Remove from group'), t('Cancel')], destructiveButtonIndex: 1, cancelButtonIndex: 2, title: name },
        i => (i === 0 ? doRole() : i === 1 ? doRemove() : undefined),
      );
    } else {
      showDialog(name, undefined, [
        { text: roleAction, onPress: doRole },
        { text: t('Remove from group'), style: 'destructive', onPress: doRemove },
        { text: t('Cancel'), style: 'cancel' },
      ]);
    }
  };

  const leave = () => {
    const mine = openBalance(userId ?? '');
    if (mine) {
      showDialog(
        t('Settle up before leaving'),
        `${describeNet(mine.net, mine.currency, true).text}. ${t('You can leave once your balance in this group is zero.')}`,
        [
          { text: t('OK'), style: 'cancel' },
          { text: t('Settle up'), onPress: () => navigation.navigate('SettleUp', { groupId }) },
        ],
      );
      return;
    }
    if (amAdmin && admins.length === 1 && active.length > 1) {
      showDialog(t('Choose another admin first'), t("You're the only admin. Make someone else an admin, then you can leave."));
      return;
    }
    const waiting = items.filter(i => i.group_id === groupId).length;
    confirm(
      t('Leave this group?'),
      `${t("You'll lose access to it. Your history stays in the group.")}${waiting ? `\n\n${tn(waiting, '{count} entry you added here is still waiting to sync and will fail once you leave.', '{count} entries you added here are still waiting to sync and will fail once you leave.')}` : ''}`,
      'Leave',
      () =>
        run(async () => {
          await leaveGroup(groupId);
          invalidate('groups');
          invalidate('activity');
          toast(t('You left {name}', { name: data.group.name }));
          navigation.popToTop();
        }),
    );
  };

  const shareInvite = (token: string) =>
    Share.share({
      message: `${t('Join "{group}" on ESplit:', { group: data.group.name })}\n${inviteLink(token)}\n\n${t('Or open ESplit, tap Join, and paste this code:')}\n${token}`,
    });

  return (
    <Screen>
      {actionError ? <Banner icon="alert" tone="error" text={actionError} /> : null}
      <Section title={`${t('Members')} · ${active.length}`}>
        {active.map(m => {
          const name = m.profile?.display_name ?? t('Member');
          const canManage = amAdmin && !archived && m.user_id !== userId;
          return (
            <Row
              key={m.user_id}
              title={`${name}${m.user_id === userId ? ` (${t('you')})` : ''}`}
              subtitle={m.joined_at ? t('Joined {date}', { date: formatDay(m.joined_at) }) : undefined}
              left={<Avatar userId={m.user_id} name={name} photo={m.profile?.avatar_url} />}
              right={m.role === 'admin' ? <Tag label={t('Admin')} tone="admin" /> : undefined}
              onPress={canManage ? () => manage(m) : undefined}
              chevron={canManage}
              accessibilityLabel={`${name}${m.role === 'admin' ? `, ${t('admin')}` : ''}`}
              accessibilityHint={canManage ? t('Change role or remove') : undefined}
            />
          );
        })}
      </Section>

      {!archived ? (
        <Button label={t('Add from contacts')} icon="users" onPress={() => navigation.navigate('Contacts', { groupId })} />
      ) : null}

      {amAdmin && !archived ? (
        <Section title={t('Invite people')} footer={t('Codes work for 7 days.')}>
          {(invites.data ?? []).map(inv => (
            <Row
              key={inv.id}
              title={`${t('Code')} …${inv.token.slice(-6)}`}
              subtitle={t('Expires {date}', { date: formatDay(inv.expires_at) })}
              onPress={() =>
                showDialog(t('Invite code'), undefined, [
                  { text: t('Share'), onPress: () => shareInvite(inv.token) },
                  {
                    text: t('Revoke'),
                    style: 'destructive',
                    onPress: () =>
                      run(async () => {
                        await revokeInvite(inv.id);
                        await invites.refresh();
                        toast(t('Invite code revoked'));
                      }),
                  },
                  { text: t('Cancel'), style: 'cancel' },
                ])
              }
              chevron
            />
          ))}
          <View style={{ padding: space.lg }}>
            <Button
              label={t('Create invite code')}
              icon="share"
              busy={busy}
              onPress={() => run(async () => { const inv = await createInvite(groupId); await invites.refresh(); await shareInvite(inv.token); })}
            />
          </View>
        </Section>
      ) : !archived ? (
        <Section title={t('Invite people')} footer={t('Codes work for 7 days.')}>
          <View style={{ padding: space.lg }}>
            <Button
              label={t('Share invite code')}
              kind="secondary"
              icon="share"
              busy={busy}
              onPress={() => run(async () => { const inv = await createInvite(groupId); await shareInvite(inv.token); })}
            />
          </View>
        </Section>
      ) : null}

      {departed.length ? (
        <Section title={t('Former members')}>
          {departed.map(m => (
            <Row key={m.user_id} title={m.profile?.display_name ?? t('Former member')} left={<Avatar userId={m.user_id} name={m.profile?.display_name ?? '?'} departed />} titleStyle={{ color: c.textSecondary }} />
          ))}
        </Section>
      ) : null}

      <Button label={t('Leave group')} kind="destructive" busy={busy} onPress={leave} />
      <Text style={[type.footnote, { color: c.textSecondary }]}>{t('Your history stays in the group after you leave.')}</Text>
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
  const leave = useUnsavedChanges(dirty, t("Your changes to this group haven't been saved."));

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
    return <Loading label={t('Loading group')} />;
  }
  if (!data) {
    return <ErrorState message={error?.userMessage ?? t('This group could not be loaded.')} onRetry={refresh} secondaryLabel={t('Go back')} onSecondary={() => navigation.goBack()} />;
  }
  const amAdmin = !!data.members.find(m => m.user_id === userId && m.status === 'active' && m.role === 'admin');
  const archived = !!data.group.archived_at;
  // expenseAmounts counts every expense; the visible list may be limited to recent history.
  const moneyRecorded = (data.expenseAmounts ?? data.expenses).length > 0 || data.settlements.length > 0;
  const editable = amAdmin && !archived;
  const nameError = !name.trim() ? t('Enter a group name.') : null;

  return (
    <Screen>
      {actionError ? <Banner icon="alert" tone="error" text={actionError} /> : null}
      {!amAdmin ? <Banner icon="alert" text={t('Only group admins can change these settings.')} /> : null}
      <GroupAppearance group={data.group} editable={editable} />
      <TextField label={t('Group name')} value={name} onChangeText={setName} editable={editable} maxLength={100} error={editable ? nameError : null} />
      <TextField label={t('Description')} value={description} onChangeText={setDescription} editable={editable} multiline maxLength={500} />
      <CurrencyField
        value={currency}
        disabled={!editable}
        onPress={() => navigation.navigate('CurrencyPicker', { selected: currency, returnTo: 'GroupSettings', groupId })}
        helper={moneyRecorded && editable ? t('Amounts keep their numbers; only the currency changes.') : undefined}
      />
      {editable ? (
        <Button
          label={t('Save changes')}
          disabled={!dirty || !!nameError}
          busy={busy}
          onPress={() => {
            const save = () =>
              run(async () => {
                await updateGroup(groupId, name.trim(), description.trim() || null, currency);
                invalidate(`group:${groupId}`);
                invalidate('groups');
                invalidate('activity');
                toast(t('Group updated'));
                leave(() => navigation.goBack());
              });
            // Relabelling every recorded amount affects everyone, so it is confirmed first.
            if (moneyRecorded && currency !== data.group.base_currency) {
              showDialog(
                t('Change currency to {currency}?', { currency }),
                t('Every amount in this group keeps its number and switches to {currency}, for everyone. Use this to fix a group set up in the wrong currency.', { currency }),
                [{ text: t('Cancel'), style: 'cancel' }, { text: t('Change'), onPress: save }],
              );
            } else {
              save();
            }
          }}
        />
      ) : null}
      {!archived ? <MuteRow groupId={groupId} /> : null}
      {PREMIUM_ENABLED ? (
        <GroupPremiumSection
          groupId={groupId}
          amAdmin={amAdmin}
          archived={archived}
          nameOf={id => data.members.find(m => m.user_id === id)?.profile?.display_name ?? t('a member')}
        />
      ) : null}
      {editable ? (
        <Section title={t('Danger zone')} footer={t('Makes the group read-only. History is kept.')}>
          <View style={{ padding: space.lg }}>
            <Button
              label={t('Archive group')}
              kind="destructive"
              onPress={() =>
                confirm(t('Archive this group?'), t('Nobody will be able to add expenses or payments. An admin can unarchive it later.'), t('Archive'), () =>
                  run(async () => {
                    await archiveGroup(groupId);
                    invalidate(`group:${groupId}`);
                    invalidate('groups');
                    toast(t('Group archived'));
                    leave(() => navigation.goBack());
                  }),
                )
              }
            />
          </View>
        </Section>
      ) : null}
      {amAdmin && archived ? (
        <Section title={t('Archived')} footer={t('Unarchiving lets everyone add expenses and payments again. Old invite links stay off; share a new one.')}>
          <View style={{ padding: space.lg }}>
            <Button
              label={t('Unarchive group')}
              kind="secondary"
              busy={busy}
              onPress={() =>
                confirm(
                  t('Unarchive this group?'),
                  t('Everyone in it will be able to add expenses and payments again.'),
                  t('Unarchive'),
                  () =>
                    run(async () => {
                      await unarchiveGroup(groupId);
                      invalidate(`group:${groupId}`);
                      invalidate('groups');
                      toast(t('Group unarchived'));
                    }),
                  'default',
                )
              }
            />
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}

/** Mutes this group's pushes for you only; everyone else still gets theirs. */
function MuteRow({ groupId }: { groupId: string }) {
  const c = useColors();
  const prefs = useResource('notification-prefs', getNotificationPrefs);
  const [local, setLocal] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const muted = local ?? !!prefs.data?.muted_groups.includes(groupId);
  return (
    <Section footer={problem ?? t('Only for you. Others in the group still get theirs.')}>
      <Row
        title={t('Mute notifications')}
        right={
          <Switch
            value={muted}
            disabled={!prefs.data}
            onValueChange={v => {
              setLocal(v);
              setProblem(null);
              setGroupMuted(groupId, v)
                .then(() => prefs.refresh())
                .then(() => setLocal(null))
                .catch(e => {
                  setLocal(null);
                  setProblem(toAppError(e).userMessage);
                });
            }}
            trackColor={{ false: c.surfaceMuted, true: c.primaryFill }}
            thumbColor="#FFFFFF"
            ios_backgroundColor={c.surfaceMuted}
            accessibilityLabel={t('Mute notifications for this group')}
          />
        }
      />
    </Section>
  );
}
