// The first thing the app shows. The native launch screen is a plain deep
// emerald, so this is where the brand arrives: the two halves of the coin
// swing in from either side and close above the name, the group centred on screen; a
// ring of light pulses out as they meet, and the name rises in letter by
// letter beneath. When the app knows where to go, the coin swells slightly
// and the whole layer dissolves into the first screen.
// Transform and opacity only, on the UI thread. Reduce Motion shows the final
// frame and simply fades.
import React, { useEffect, useState } from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import ReAnimated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { brand, fonts } from '../theme';
import { halfPath, logoColors } from './Logo';

export const SPLASH_MARK = 104;
/** Time from first frame until the coin has closed and the name is in. */
const INTRO_MS = 1250;
/** The finished mark stays on screen this long before the splash leaves. */
const HOLD_MS = 1000;
const EXIT_MS = 360;
const NAME = 'ESplit';

function Half({ side }: { side: -1 | 1 }) {
  const c = logoColors('onDark');
  const s = SPLASH_MARK;
  const g = s * 0.08;
  return (
    <Svg width={s} height={s} style={StyleSheet.absoluteFill}>
      <Path d={halfPath(s / 2 + (side * g) / 2, s / 2, s / 2 - g / 2, side)} fill={side === -1 ? c.left : c.right} />
    </Svg>
  );
}

/** A thin mint ring that expands out of the coin and fades. */
function Ring({ delay, strength }: { delay: number; strength: number }) {
  const t = useSharedValue(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!reduce) {
      t.value = withDelay(delay, withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }));
    }
  }, [delay, reduce, t]);
  const style = useAnimatedStyle(() => ({
    opacity: t.value === 0 ? 0 : strength * (1 - t.value),
    transform: [{ scale: 0.9 + t.value * 1.6 }],
  }));
  return (
    <ReAnimated.View pointerEvents="none" style={[styles.ring, style]}>
      <Svg width={SPLASH_MARK} height={SPLASH_MARK}>
        <Circle cx={SPLASH_MARK / 2} cy={SPLASH_MARK / 2} r={SPLASH_MARK / 2 - 1.5} stroke={brand.mint} strokeWidth={1.5} fill="none" />
      </Svg>
    </ReAnimated.View>
  );
}

/** Covers the app until `done` (and the intro has played), then dissolves and unmounts. */
export function Splash({ done }: { done: boolean }) {
  const reduce = useReducedMotion();
  const [introDone, setIntroDone] = useState(false);
  const [gone, setGone] = useState(false);

  // Halves: travel in from the sides with a tilt, settle just apart, then close.
  const travel = useSharedValue(reduce ? 0 : 1);
  const close = useSharedValue(reduce ? 0 : 1);
  const pulse = useSharedValue(1);
  const glow = useSharedValue(reduce ? 1 : 0);
  const leave = useSharedValue(0);

  useEffect(() => {
    if (reduce) {
      const t = setTimeout(() => setIntroDone(true), 300 + HOLD_MS);
      return () => clearTimeout(t);
    }
    glow.value = withTiming(1, { duration: 1100, easing: Easing.out(Easing.quad) });
    travel.value = withDelay(60, withSpring(0, { damping: 15, stiffness: 120, mass: 0.9 }));
    close.value = withDelay(560, withTiming(0, { duration: 180, easing: Easing.in(Easing.quad) }));
    pulse.value = withDelay(
      740,
      withSequence(withTiming(1.07, { duration: 140, easing: Easing.out(Easing.quad) }), withSpring(1, { damping: 9, stiffness: 180 })),
    );
    const t = setTimeout(() => setIntroDone(true), INTRO_MS + HOLD_MS);
    return () => clearTimeout(t);
  }, [reduce, glow, travel, close, pulse]);

  useEffect(() => {
    if (!done || !introDone) {
      return;
    }
    leave.value = withTiming(1, { duration: reduce ? 160 : EXIT_MS, easing: Easing.in(Easing.quad) });
    const t = setTimeout(() => setGone(true), (reduce ? 160 : EXIT_MS) + 40);
    return () => clearTimeout(t);
  }, [done, introDone, reduce, leave]);

  const left = useAnimatedStyle(() => ({
    opacity: 1 - travel.value,
    transform: [{ translateX: -(travel.value * 90 + close.value * 7) }, { rotate: `${-travel.value * 24}deg` }],
  }));
  const right = useAnimatedStyle(() => ({
    opacity: 1 - travel.value,
    transform: [{ translateX: travel.value * 90 + close.value * 7 }, { rotate: `${travel.value * 24}deg` }],
  }));
  const mark = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value * (1 + leave.value * (reduce ? 0 : 0.14)) }],
  }));
  const layer = useAnimatedStyle(() => ({ opacity: 1 - leave.value }));
  const halo = useAnimatedStyle(() => ({ opacity: glow.value, transform: [{ scale: 0.7 + glow.value * 0.3 }] }));

  if (gone) {
    return null;
  }
  return (
    <ReAnimated.View
      pointerEvents={done ? 'none' : 'auto'}
      style={[StyleSheet.absoluteFill, styles.root, layer]}
      accessible
      accessibilityLabel="ESplit is starting">
      <StatusBar barStyle="light-content" />
      <ReAnimated.View style={[StyleSheet.absoluteFill, halo]} pointerEvents="none">
        <Svg style={StyleSheet.absoluteFill} accessible={false}>
          <Defs>
            <RadialGradient id="splashGlow" cx="0.5" cy="0.5" r="0.6">
              <Stop offset="0" stopColor={brand.mint} stopOpacity={0.24} />
              <Stop offset="0.45" stopColor={brand.emerald} stopOpacity={0.1} />
              <Stop offset="1" stopColor={brand.midnight} stopOpacity={0.35} />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#splashGlow)" />
        </Svg>
      </ReAnimated.View>

      {/* Coin, name and tagline are centred on screen as one group. */}
      <View style={styles.group}>
        <View style={styles.mark}>
          <Ring delay={740} strength={0.6} />
          <Ring delay={900} strength={0.3} />
          <ReAnimated.View style={[StyleSheet.absoluteFill, mark]}>
            <ReAnimated.View style={[StyleSheet.absoluteFill, left]}>
              <Half side={-1} />
            </ReAnimated.View>
            <ReAnimated.View style={[StyleSheet.absoluteFill, right]}>
              <Half side={1} />
            </ReAnimated.View>
          </ReAnimated.View>
        </View>

        <View style={styles.words} pointerEvents="none">
          <View style={styles.nameRow}>
            {[...NAME].map((ch, i) => (
              <ReAnimated.Text
                key={i}
                entering={FadeInDown.delay(760 + i * 45).duration(420).easing(Easing.out(Easing.cubic))}
                style={styles.name}
                allowFontScaling={false}>
                {ch}
              </ReAnimated.Text>
            ))}
          </View>
          <ReAnimated.Text entering={FadeInDown.delay(1080).duration(420)} style={styles.tagline} allowFontScaling={false}>
            Split Smart. Live Better.
          </ReAnimated.Text>
        </View>
      </View>
    </ReAnimated.View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: brand.deepEmerald, alignItems: 'center', justifyContent: 'center' },
  mark: { width: SPLASH_MARK, height: SPLASH_MARK },
  ring: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  group: { alignItems: 'center', gap: 30 },
  words: { alignItems: 'center', gap: 8 },
  nameRow: { flexDirection: 'row' },
  name: { fontFamily: fonts.bold, fontSize: 32, letterSpacing: -0.4, color: brand.softWhite },
  tagline: { fontFamily: fonts.medium, fontSize: 15, letterSpacing: 0.6, color: brand.champagne },
});
