// In-app continuation of the native launch screen: the same deep emerald and
// the same coin, at the same size and position. The two halves close together,
// the name and tagline rise in, then the whole layer fades once the app knows
// where to go. Reduced motion skips straight to the final frame.
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StatusBar, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { brand, fonts } from '../theme';
import { halfPath, logoColors } from './Logo';

export const SPLASH_MARK = 96;
const ease = Easing.bezier(0.22, 1, 0.36, 1);

function Half({ side, shift }: { side: -1 | 1; shift: Animated.Value }) {
  const c = logoColors('onDark');
  const s = SPLASH_MARK;
  const g = s * 0.08;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: Animated.multiply(shift, side) }] }]}>
      <Svg width={s} height={s}>
        <Path d={halfPath(s / 2 + (side * g) / 2, s / 2, s / 2 - g / 2, side)} fill={side === -1 ? c.left : c.right} />
      </Svg>
    </Animated.View>
  );
}

/** Covers the app until `done` (and the intro has played), then fades out and unmounts. */
export function Splash({ done }: { done: boolean }) {
  const shift = useRef(new Animated.Value(10)).current;
  const words = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const [introDone, setIntroDone] = useState(false);
  const [gone, setGone] = useState(false);
  const reduce = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(r => {
      reduce.current = r;
      if (r) {
        shift.setValue(0);
        words.setValue(1);
        setIntroDone(true);
        return;
      }
      Animated.sequence([
        Animated.timing(shift, { toValue: 0, duration: 300, easing: ease, useNativeDriver: true }),
        Animated.timing(words, { toValue: 1, duration: 260, easing: ease, useNativeDriver: true }),
      ]).start(() => setIntroDone(true));
    });
  }, [shift, words]);

  useEffect(() => {
    if (!done || !introDone) {
      return;
    }
    Animated.timing(opacity, {
      toValue: 0,
      duration: reduce.current ? 0 : 220,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(() => setGone(true));
  }, [done, introDone, opacity]);

  if (gone) {
    return null;
  }
  const rise = words.interpolate({ inputRange: [0, 1], outputRange: [8, 0] });
  return (
    <Animated.View
      pointerEvents={done ? 'none' : 'auto'}
      style={[StyleSheet.absoluteFill, styles.root, { opacity }]}
      accessible
      accessibilityLabel="ESplit is starting">
      <StatusBar barStyle="light-content" />
      {/* The light that the Welcome screen's gradient picks up, gathering as the coin closes. */}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: words }]} pointerEvents="none">
        <Svg style={StyleSheet.absoluteFill} accessible={false}>
          <Defs>
            <RadialGradient id="glow" cx="0.5" cy="0.5" r="0.55">
              <Stop offset="0" stopColor={brand.mint} stopOpacity={0.2} />
              <Stop offset="1" stopColor={brand.mint} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#glow)" />
        </Svg>
      </Animated.View>
      <View style={styles.mark}>
        <Half side={-1} shift={shift} />
        <Half side={1} shift={shift} />
      </View>
      <Animated.View style={[styles.words, { opacity: words, transform: [{ translateY: rise }] }]}>
        <Text style={styles.name} allowFontScaling={false}>
          ESplit
        </Text>
        <Text style={styles.tagline} allowFontScaling={false}>
          Split Smart. Live Better.
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: brand.deepEmerald, alignItems: 'center', justifyContent: 'center' },
  mark: { width: SPLASH_MARK, height: SPLASH_MARK },
  // Hangs below the centred mark so the mark stays exactly where the native launch screen put it.
  words: { position: 'absolute', top: '50%', marginTop: SPLASH_MARK / 2 + 28, alignItems: 'center', gap: 6 },
  name: { fontFamily: fonts.bold, fontSize: 30, letterSpacing: -0.6, color: brand.softWhite },
  tagline: { fontFamily: fonts.medium, fontSize: 15, letterSpacing: 0.4, color: brand.champagne },
});
