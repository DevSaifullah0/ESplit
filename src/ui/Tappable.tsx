// Pressable with a physical response: it gives a little under the finger and
// springs back on release. Runs on the UI thread (Reanimated), so the feedback
// keeps up even while JavaScript is busy. Reduce Motion keeps it still.
import React, { useState } from 'react';
import { Pressable, PressableProps, StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { springs } from '../theme';
import { haptic } from './haptics';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type TappableProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  /** Extra style while the finger is down (e.g. a pressed fill colour). */
  pressedStyle?: StyleProp<ViewStyle>;
  /** How far the surface gives: 0.97 for buttons, 0.98 for large cards. */
  scaleTo?: number;
  /** Light tap on press-in, for primary actions only. */
  tapHaptic?: boolean;
};

export function Tappable({ style, pressedStyle, scaleTo = 0.97, tapHaptic, onPressIn, onPressOut, disabled, ...rest }: TappableProps) {
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);
  const [pressed, setPressed] = useState(false);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={e => {
        if (!reduce) {
          scale.value = withSpring(scaleTo, springs.press);
        }
        if (pressedStyle) {
          setPressed(true);
        }
        if (tapHaptic) {
          haptic.tap();
        }
        onPressIn?.(e);
      }}
      onPressOut={e => {
        scale.value = withSpring(1, springs.press);
        if (pressedStyle) {
          setPressed(false);
        }
        onPressOut?.(e);
      }}
      style={[style, pressed && pressedStyle, animated]}
    />
  );
}
