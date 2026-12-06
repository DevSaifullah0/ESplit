// Light / dark switch for the Home header. The track shows both ends (sun on
// the left, moon on the right); the thumb slides on the shared `slide` spring
// and its sun turns into the moon on the way across. The full-screen loader
// while the app re-themes lives in ThemeProvider.
import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import ReAnimated, { interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { minTouch, radius, shadows, springs, useColors, useTheme } from '../theme';
import { haptic } from './haptics';
import { Icon } from './Icon';
import { t, useDirection } from '../i18n';

const TRACK_W = 60;
const TRACK_H = 34;
const THUMB = 28;
const PAD = (TRACK_H - 2 - THUMB) / 2; // inside the 1pt border
const TRAVEL = TRACK_W - 2 - PAD * 2 - THUMB;

export function ThemeSwitch() {
  const c = useColors();
  const { scheme, setMode } = useTheme();
  const isDark = scheme === 'dark';
  // Transforms don't mirror: in right-to-left the thumb travels the other way.
  const travel = useDirection() === 'rtl' ? -TRAVEL : TRAVEL;
  // 0 = light, 1 = dark.
  const p = useSharedValue(isDark ? 1 : 0);

  useEffect(() => {
    p.value = withSpring(isDark ? 1 : 0, springs.slide);
  }, [isDark, p]);

  const toggle = () => {
    haptic.selection();
    setMode(isDark ? 'light' : 'dark');
  };

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: p.value * travel }] }));
  const sun = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0, 0.6], [1, 0], 'clamp'),
    transform: [{ rotate: `${p.value * -90}deg` }, { scale: interpolate(p.value, [0, 1], [1, 0.6]) }],
  }));
  const moon = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0.4, 1], [0, 1], 'clamp'),
    transform: [{ rotate: `${(1 - p.value) * 90}deg` }, { scale: interpolate(p.value, [0, 1], [0.6, 1]) }],
  }));

  return (
    <Pressable
      onPress={toggle}
      accessibilityRole="switch"
      accessibilityLabel={t('Dark mode')}
      accessibilityState={{ checked: isDark }}
      hitSlop={4}
      style={({ pressed }) => [styles.hit, pressed && styles.pressed]}>
      <View style={[styles.track, { backgroundColor: c.surfaceMuted, borderColor: c.border }]}>
        {/* The ends: whichever the thumb isn't covering hints at the other mode. */}
        <View style={[styles.end, styles.left]}>
          <Icon name="sun" color={c.textSecondary} size={14} />
        </View>
        <View style={[styles.end, styles.right]}>
          <Icon name="moon" color={c.textSecondary} size={14} />
        </View>
        <ReAnimated.View style={[styles.thumb, shadows.sm, { backgroundColor: c.surface }, thumb]}>
          <ReAnimated.View style={[styles.glyph, sun]}>
            <Icon name="sun" color={c.accent} size={17} />
          </ReAnimated.View>
          <ReAnimated.View style={[styles.glyph, moon]}>
            <Icon name="moon" color={c.link} size={16} />
          </ReAnimated.View>
        </ReAnimated.View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hit: { minHeight: minTouch, justifyContent: 'center' },
  pressed: { opacity: 0.85 },
  track: { width: TRACK_W, height: TRACK_H, borderRadius: radius.full, borderWidth: 1, padding: PAD, justifyContent: 'center' },
  end: { position: 'absolute', top: 0, bottom: 0, width: THUMB, alignItems: 'center', justifyContent: 'center', opacity: 0.55 },
  left: { start: PAD },
  right: { end: PAD },
  thumb: { width: THUMB, height: THUMB, borderRadius: THUMB / 2, alignItems: 'center', justifyContent: 'center' },
  glyph: { position: 'absolute' },
});
