// ESplit mark: a coin split into two halves. The same geometry is drawn by
// scripts/brand/make-assets.swift for the app icon and launch screens.
import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { brand, fonts, useColors } from '../theme';

/** Half-disc of radius r centred on (cx, cy); `side` -1 = left, 1 = right. */
export const halfPath = (cx: number, cy: number, r: number, side: -1 | 1) =>
  `M${cx} ${cy - r} A${r} ${r} 0 0 ${side === 1 ? 1 : 0} ${cx} ${cy + r} Z`;

export type LogoTone = 'onDark' | 'onLight';

export function logoColors(tone: LogoTone) {
  return tone === 'onDark'
    ? { left: brand.softWhite, right: brand.mint }
    : { left: brand.deepEmerald, right: brand.emerald };
}

/** The split coin; `gap` is the space between the halves in points. */
export function LogoMark({ size = 48, tone = 'onLight', gap }: { size?: number; tone?: LogoTone; gap?: number }) {
  const c = logoColors(tone);
  const g = gap ?? size * 0.08;
  const r = size / 2 - g / 2;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} accessible={false}>
      <Path d={halfPath(size / 2 - g / 2, size / 2, r, -1)} fill={c.left} />
      <Path d={halfPath(size / 2 + g / 2, size / 2, r, 1)} fill={c.right} />
    </Svg>
  );
}

/** Mark plus wordmark, for auth and profile surfaces. */
export function Lockup({ size = 40, tone }: { size?: number; tone?: LogoTone }) {
  const c = useColors();
  const t = tone ?? (c.background === brand.midnight ? 'onDark' : 'onLight');
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: size * 0.3 }}
      accessible
      accessibilityRole="image"
      accessibilityLabel="ESplit">
      <LogoMark size={size} tone={t} />
      <Text
        style={{ fontFamily: fonts.bold, fontSize: size * 0.7, letterSpacing: -0.5, color: t === 'onDark' ? brand.softWhite : c.textPrimary }}
        allowFontScaling={false}>
        ESplit
      </Text>
    </View>
  );
}
