// Shared motion for brand surfaces (splash, onboarding, auth). Transform and
// opacity only, on the native driver. With Reduce Motion on, content appears
// in place without travelling.
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleProp, ViewStyle } from 'react-native';
import ReAnimated, { Easing as REasing, FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { durations, staggerDelay } from '../theme';

/** Confident arrival: fast start, long settle. */
export const easeOut = Easing.bezier(0.16, 1, 0.3, 1);

export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then(r => live && setReduce(r));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

/**
 * Rises into place once on mount. `order` staggers siblings by 55 ms, capped
 * so the last element never waits more than ~330 ms.
 */
export function Reveal({
  children,
  order = 0,
  distance = 14,
  style,
}: {
  children: React.ReactNode;
  order?: number;
  distance?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduce = useReducedMotion();
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.timing(t, {
      toValue: 1,
      duration: 460,
      delay: Math.min(order, 6) * 55,
      easing: easeOut,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [t, order]);
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 0 : distance, 0] });
  return <Animated.View style={[style, { opacity: t, transform: [{ translateY }] }]}>{children}</Animated.View>;
}

/** A short horizontal shake, for a rejected entry (wrong code). */
export function shake(value: Animated.Value, reduce: boolean) {
  if (reduce) {
    return;
  }
  value.setValue(0);
  Animated.sequence(
    [10, -8, 6, -4, 0].map(x => Animated.timing(value, { toValue: x, duration: 55, useNativeDriver: true })),
  ).start();
}

/**
 * List item / section entrance on the UI thread (Reanimated): fades and rises
 * in, staggered by `index`. Layout animations follow the system Reduce Motion
 * setting automatically.
 */
export function Enter({
  index = 0,
  children,
  style,
}: {
  index?: number;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <ReAnimated.View
      style={style}
      entering={FadeInDown.delay(staggerDelay(index)).duration(durations.enter).easing(REasing.out(REasing.exp))}
      exiting={FadeOut.duration(durations.exit)}
      layout={LinearTransition.springify().damping(20).stiffness(180)}>
      {children}
    </ReAnimated.View>
  );
}
