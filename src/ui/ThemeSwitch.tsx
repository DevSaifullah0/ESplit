// Light / dark switch for the Home header. The thumb carries the sun or the
// moon and slides on the shared `slide` spring.
import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import ReAnimated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { minTouch, radius, shadows, springs, useColors, useTheme } from '../theme';
import { haptic } from './haptics';
import { Icon } from './Icon';

const TRACK_W = 56;
const TRACK_H = 32;
const THUMB = 26;
const INSET = (TRACK_H - THUMB) / 2 - 1; // inside the 1pt border
const TRAVEL = TRACK_W - THUMB - INSET * 2 - 2;

export function ThemeSwitch() {
  const c = useColors();
  const { scheme, setMode } = useTheme();
  const isDark = scheme === 'dark';
  const x = useSharedValue(isDark ? TRAVEL : 0);

  useEffect(() => {
    x.value = withSpring(isDark ? TRAVEL : 0, springs.slide);
  }, [isDark, x]);

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <Pressable
      onPress={() => {
        haptic.selection();
        setMode(isDark ? 'light' : 'dark');
      }}
      accessibilityRole="switch"
      accessibilityLabel="Dark mode"
      accessibilityState={{ checked: isDark }}
      hitSlop={4}
      style={styles.hit}>
      <View style={[styles.track, { backgroundColor: c.surfaceMuted, borderColor: c.border }]}>
        <ReAnimated.View style={[styles.thumb, shadows.sm, { backgroundColor: c.surface, shadowColor: c.shadow }, thumb]}>
          <Icon name={isDark ? 'moon' : 'sun'} color={isDark ? c.link : c.accent} size={16} />
        </ReAnimated.View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hit: { minHeight: minTouch, justifyContent: 'center' },
  track: { width: TRACK_W, height: TRACK_H, borderRadius: radius.full, borderWidth: 1, padding: INSET, justifyContent: 'center' },
  thumb: { width: THUMB, height: THUMB, borderRadius: THUMB / 2, alignItems: 'center', justifyContent: 'center' },
});
