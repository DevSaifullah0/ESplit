// A group's look: photo, colour and emoji. Each choice saves straight away
// (it's cosmetic, and there's nothing to undo money-wise). Admins only.
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Group, GroupColor, removeGroupPhoto, setGroupAppearance, uploadGroupPhoto } from '../data/api';
import { toAppError } from '../domain/errors';
import { haptic } from '../ui/haptics';
import { invalidate } from '../state/invalidate';
import { GROUP_COLORS, GROUP_EMOJI, GroupAvatar, groupColor } from '../ui/GroupAvatar';
import { Icon } from '../ui/Icon';
import { pickPhoto } from '../ui/pickPhoto';
import { Button } from '../ui/components';
import { useToast } from '../ui/Toast';
import { fonts, radius, space, type, useColors } from '../theme';
import { t } from '../i18n';

export function GroupAppearance({ group, editable }: { group: Group; editable: boolean }) {
  const c = useColors();
  const toast = useToast();
  // What's shown: the saved look, overridden by the last successful change here.
  const [look, setLook] = useState<Pick<Group, 'color' | 'emoji' | 'photo_path' | 'photo_url'>>({});
  const [busy, setBusy] = useState<null | 'photo' | 'look'>(null);
  const [error, setError] = useState<string | null>(null);
  const cur = { ...group, ...look };
  const color = groupColor(cur).key;

  const save = async (next: { color: GroupColor | null; emoji: string | null; photo_path: string | null }, photoUrl?: string | null) => {
    await setGroupAppearance(group.id, next.color, next.emoji, next.photo_path);
    setLook({ ...next, photo_url: next.photo_path ? photoUrl ?? cur.photo_url : null });
    invalidate(`group:${group.id}`);
    invalidate('groups');
  };

  const choose = (patch: { color?: GroupColor; emoji?: string | null }) => {
    if (busy) {
      return;
    }
    haptic.tap();
    setBusy('look');
    setError(null);
    save({ color: patch.color ?? color, emoji: patch.emoji !== undefined ? patch.emoji : cur.emoji ?? null, photo_path: cur.photo_path ?? null })
      .catch(e => setError(toAppError(e).userMessage))
      .finally(() => setBusy(null));
  };

  const choosePhoto = async () => {
    if (busy) {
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
    setBusy('photo');
    const old = cur.photo_path ?? null;
    try {
      const path = await uploadGroupPhoto(group.id, picked.base64);
      try {
        await save({ color, emoji: cur.emoji ?? null, photo_path: path }, picked.uri);
      } catch (e) {
        removeGroupPhoto(path); // not attached to the group, so don't leave it behind
        throw e;
      }
      if (old) {
        removeGroupPhoto(old);
      }
      toast(t('Group photo updated'));
    } catch (e) {
      setError(toAppError(e).userMessage);
    } finally {
      setBusy(null);
    }
  };

  const removePhoto = () => {
    if (busy || !cur.photo_path) {
      return;
    }
    const old = cur.photo_path;
    setBusy('photo');
    setError(null);
    save({ color, emoji: cur.emoji ?? null, photo_path: null })
      .then(() => {
        removeGroupPhoto(old);
        toast(t('Group photo removed'));
      })
      .catch(e => setError(toAppError(e).userMessage))
      .finally(() => setBusy(null));
  };

  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={styles.top}>
        <View>
          <GroupAvatar group={cur} size={72} />
          {busy ? (
            <View style={[StyleSheet.absoluteFill, styles.veil]}>
              <ActivityIndicator color="#FFFFFF" />
            </View>
          ) : null}
        </View>
        <View style={styles.topText}>
          <Text style={[type.headline, { color: c.textPrimary }]}>{t('Group look')}</Text>
          <Text style={[type.footnote, { color: c.textSecondary }]}>
            {editable ? t('Shown on Home, in your groups and to every member.') : t('Only group admins can change this.')}
          </Text>
        </View>
      </View>

      {editable ? (
        <>
          <View style={styles.buttons}>
            <View style={styles.flex}>
              <Button label={cur.photo_path ? t('Change photo') : t('Add photo')} icon="plus" kind="secondary" onPress={choosePhoto} disabled={!!busy} />
            </View>
            {cur.photo_path ? (
              <View style={styles.flex}>
                <Button label={t('Remove photo')} kind="secondary" onPress={removePhoto} disabled={!!busy} />
              </View>
            ) : null}
          </View>

          <Text style={[type.label, { color: c.textSecondary }]}>{t('Colour')}</Text>
          <View style={styles.wrap} accessibilityRole="radiogroup">
            {GROUP_COLORS.map(col => {
              const on = col.key === color;
              return (
                <Pressable
                  key={col.key}
                  onPress={() => !on && choose({ color: col.key })}
                  disabled={!!busy}
                  accessibilityRole="radio"
                  accessibilityLabel={t(col.label)}
                  accessibilityState={{ selected: on, disabled: !!busy }}
                  hitSlop={4}
                  style={[styles.swatch, { borderColor: on ? c.textPrimary : 'transparent' }]}>
                  <Svg width={36} height={36}>
                    <Defs>
                      <LinearGradient id={`sw-${col.key}`} x1="0" y1="0" x2="1" y2="1">
                        <Stop offset="0" stopColor={col.from} />
                        <Stop offset="1" stopColor={col.to} />
                      </LinearGradient>
                    </Defs>
                    <Rect width={36} height={36} rx={18} fill={`url(#sw-${col.key})`} />
                  </Svg>
                  {on ? (
                    <View style={[StyleSheet.absoluteFill, styles.center]}>
                      <Icon name="check" color="#FFFFFF" size={16} />
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          <Text style={[type.label, { color: c.textSecondary }]}>{cur.photo_path ? t('Emoji (shown when there is no photo)') : t('Emoji')}</Text>
          <View style={styles.wrap} accessibilityRole="radiogroup">
            <Pressable
              onPress={() => cur.emoji && choose({ emoji: null })}
              disabled={!!busy}
              accessibilityRole="radio"
              accessibilityLabel={t('No emoji, use the first letter')}
              accessibilityState={{ selected: !cur.emoji, disabled: !!busy }}
              style={[styles.emoji, { backgroundColor: c.surfaceMuted, borderColor: !cur.emoji ? c.link : 'transparent' }]}>
              <Text style={[type.headline, { color: c.textPrimary, fontFamily: fonts.bold }]}>{group.name.trim()[0]?.toUpperCase() ?? 'A'}</Text>
            </Pressable>
            {GROUP_EMOJI.map(e => {
              const on = cur.emoji === e;
              return (
                <Pressable
                  key={e}
                  onPress={() => !on && choose({ emoji: e })}
                  disabled={!!busy}
                  accessibilityRole="radio"
                  accessibilityLabel={e}
                  accessibilityState={{ selected: on, disabled: !!busy }}
                  style={[styles.emoji, { backgroundColor: c.surfaceMuted, borderColor: on ? c.link : 'transparent' }]}>
                  <Text style={styles.emojiText} allowFontScaling={false}>
                    {e}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {error ? (
            <Text style={[type.footnote, { color: c.danger }]} accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.md },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  topText: { flex: 1, gap: 2 },
  veil: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000059', borderRadius: 22 },
  buttons: { flexDirection: 'row', gap: space.sm },
  flex: { flex: 1 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  swatch: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', justifyContent: 'center' },
  emoji: { width: 44, height: 44, borderRadius: radius.md, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  emojiText: { fontSize: 22 },
});
