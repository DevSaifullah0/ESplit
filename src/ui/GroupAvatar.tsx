// A group's picture: its photo, else its emoji, else its first letter, on the
// group's colour. Groups without a chosen colour get a stable one from their id.
import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import type { GroupColor } from '../data/api';
import { fonts } from '../theme';
import { tk } from '../i18n/t';

export const GROUP_COLORS: { key: GroupColor; label: string; from: string; to: string }[] = [
  { key: 'emerald', label: tk('Emerald'), from: '#2AA578', to: '#0F4A3A' },
  { key: 'mint', label: tk('Mint'), from: '#5BDBA3', to: '#1E8E65' },
  { key: 'ocean', label: tk('Ocean'), from: '#4C9BFF', to: '#1B4F9C' },
  { key: 'indigo', label: tk('Indigo'), from: '#8B83FF', to: '#3E33A8' },
  { key: 'berry', label: tk('Berry'), from: '#EE6A98', to: '#8E1F4C' },
  { key: 'coral', label: tk('Coral'), from: '#FF9473', to: '#C2412A' },
  { key: 'amber', label: tk('Amber'), from: '#F7C556', to: '#B7791F' },
  { key: 'slate', label: tk('Slate'), from: '#8A9AB0', to: '#334155' },
];

export const GROUP_EMOJI = ['✈️', '🏠', '🍽️', '🎉', '🏖️', '🚗', '🛒', '⚽', '🎓', '💼', '☕', '🎮', '❤️', '🏕️', '🎵', '🐾'];

export function groupColor(g: { id: string; color?: GroupColor | null }) {
  const chosen = g.color && GROUP_COLORS.find(c => c.key === g.color);
  if (chosen) {
    return chosen;
  }
  let h = 0;
  for (let i = 0; i < g.id.length; i++) {
    h = (h * 31 + g.id.charCodeAt(i)) >>> 0;
  }
  return GROUP_COLORS[h % GROUP_COLORS.length];
}

export function GroupAvatar({
  group,
  size = 44,
}: {
  group: { id: string; name: string; color?: GroupColor | null; emoji?: string | null; photo_url?: string | null };
  size?: number;
}) {
  const [broken, setBroken] = useState(false);
  const col = groupColor(group);
  const r = Math.round(size * 0.3);
  const photo = group.photo_url && !broken ? group.photo_url : null;
  const gid = `ga-${col.key}`;
  return (
    <View
      style={[styles.box, { width: size, height: size, borderRadius: r }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={col.from} />
            <Stop offset="1" stopColor={col.to} />
          </LinearGradient>
        </Defs>
        <Rect width={size} height={size} rx={r} fill={`url(#${gid})`} />
      </Svg>
      {photo ? (
        <Image source={{ uri: photo }} style={{ width: size, height: size, borderRadius: r }} resizeMode="cover" onError={() => setBroken(true)} />
      ) : group.emoji ? (
        <Text style={{ fontSize: size * 0.5, lineHeight: size * 0.62 }} allowFontScaling={false}>
          {group.emoji}
        </Text>
      ) : (
        <Text style={[styles.letter, { fontSize: size * 0.42 }]} allowFontScaling={false}>
          {group.name.trim()[0]?.toUpperCase() ?? '?'}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  letter: { fontFamily: fonts.bold, color: '#FFFFFF' },
});
