// Group settings → Group Premium. One admin pays; everyone in the group gets the
// group features. Shows who covers the group, lets an admin add it (buying it,
// or moving the Group Premium they already have), and lets the buyer remove it.
import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { assignGroupPremium, fetchGroupPremium, GroupPremium, unassignGroupPremium } from '../data/premium';
import { subscriptionLive } from '../domain/entitlements';
import { toAppError } from '../domain/errors';
import { invalidate } from '../state/invalidate';
import { track, usePremium } from '../state/premium';
import { t } from '../i18n';
import { type, useColors } from '../theme';
import { Row, Section } from './components';
import { showDialog } from './Dialog';
import { Icon } from './Icon';
import { PremiumBadge, useOpenPaywall } from './Premium';
import { formatDay } from '../screens/groupData';
import { useToast } from './Toast';

export function GroupPremiumSection({ groupId, amAdmin, archived, nameOf }: {
  groupId: string;
  amAdmin: boolean;
  archived: boolean;
  nameOf: (userId: string) => string;
}) {
  const c = useColors();
  const toast = useToast();
  const premium = usePremium();
  const openPaywall = useOpenPaywall();
  const [state, setState] = useState<GroupPremium | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => fetchGroupPremium(groupId).then(setState).catch(() => {});
  useEffect(() => {
    load();
    track('group_premium_viewed', { source: 'group_settings', admin: amAdmin });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId]);

  const now = Date.now();
  const mine = premium.ent?.subscriptions.find(s => s.entitlement === 'group' && subscriptionLive(s, now)) ?? null;

  const assign = () => {
    const go = async () => {
      setBusy(true);
      try {
        setState(await assignGroupPremium(groupId));
        track('group_premium_assigned', { source: 'settings', moved: !!mine?.assigned_group_id });
        invalidate('premium');
        invalidate(`group:${groupId}`);
        toast(t('Group Premium is on for this group.'));
      } catch (e) {
        showDialog(t("Couldn't add Group Premium"), toAppError(e).userMessage);
      } finally {
        setBusy(false);
      }
    };
    if (mine?.assigned_group_id && mine.assigned_group_id !== groupId) {
      showDialog(t('Move Group Premium here?'), t('Your Group Premium covers one group at a time. It will stop on the other group.'), [
        { text: t('Cancel'), style: 'cancel' },
        { text: t('Move'), onPress: go },
      ]);
    } else {
      go();
    }
  };

  const remove = () =>
    showDialog(t('Remove Group Premium from this group?'), t('Members keep all their data. You can put it on another group you admin.'), [
      { text: t('Cancel'), style: 'cancel' },
      {
        text: t('Remove'),
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await unassignGroupPremium(groupId);
            invalidate('premium');
            invalidate(`group:${groupId}`);
            await load();
          } catch (e) {
            showDialog(t("Couldn't remove Group Premium"), toAppError(e).userMessage);
          } finally {
            setBusy(false);
          }
        },
      },
    ]);

  const active = !!state?.active;
  const footer = active
    ? t('Everyone in this group gets full history, group insights, group reports and more receipt photos. Only the person who added it pays.')
    : amAdmin
      ? t('One admin pays and everyone in this group gets full history, group insights, group reports and more receipt photos.')
      : t('An admin of this group can add Group Premium for everyone.');

  return (
    <Section title={t('Group Premium')} footer={footer}>
      {active ? (
        <Row
          title={state?.purchased_by_me ? t('On, paid by you') : t('On, paid by {name}', { name: state?.purchased_by ? nameOf(state.purchased_by) : t('a member') })}
          subtitle={state?.expires_at
            ? state.will_renew ? t('Renews on {date}', { date: formatDay(state.expires_at.slice(0, 10)) }) : t('Ends on {date}', { date: formatDay(state.expires_at.slice(0, 10)) })
            : undefined}
          left={<Icon name="users" color={c.accent} size={22} />}
          right={<PremiumBadge />}
        />
      ) : (
        <Row
          title={t('Not on')}
          left={<Icon name="users" color={c.textSecondary} size={22} />}
          right={<Text style={[type.footnote, { color: c.textSecondary }]}>{t('Free')}</Text>}
        />
      )}
      {!active && amAdmin && !archived ? (
        <Row
          title={mine ? (mine.assigned_group_id ? t('Move my Group Premium here') : t('Use my Group Premium here')) : t('Add Group Premium')}
          left={<Icon name="plus" color={c.link} size={22} />}
          onPress={busy ? undefined : mine ? assign : () => openPaywall('export_group', groupId, 'group')}
          chevron
        />
      ) : null}
      {active && state?.purchased_by_me ? (
        <Row title={t('Remove from this group')} left={<Icon name="close" color={c.danger} size={22} />} onPress={busy ? undefined : remove} />
      ) : null}
    </Section>
  );
}
