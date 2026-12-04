// Floating bottom navigation: four destinations around a raised Add button.
// The bar is a layered translucent surface; content scrolls beneath it. One
// tinted pill slides to the active destination instead of each tab lighting
// up on its own, so the eye follows the move.
import React, { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts, radius, shadows, space, springs, useColors } from '../theme';
import { haptic } from './haptics';
import { Icon, IconName } from './Icon';
import { Tappable } from './Tappable';

const META: Record<string, { icon: IconName; label: string }> = {
  Home: { icon: 'home', label: 'Home' },
  Groups: { icon: 'users', label: 'Groups' },
  Insights: { icon: 'chart', label: 'Insights' },
  Settings: { icon: 'settings', label: 'Settings' },
};

const PILL_W = 52;
const PAD = space.xs;

function TabIcon({ name, color, focused }: { name: IconName; color: string; focused: boolean }) {
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);
  useEffect(() => {
    if (focused && !reduce) {
      scale.value = withSequence(withTiming(1.14, { duration: 110 }), withSpring(1, springs.press));
    }
  }, [focused, reduce, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={style}>
      <Icon name={name} color={color} size={22} />
    </Animated.View>
  );
}

export function FloatingTabBar({ state, navigation, onAdd }: BottomTabBarProps & { onAdd: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);
  const slot = width > 0 ? (width - PAD * 2) / state.routes.length : 0;
  const x = useSharedValue(0);
  const ready = slot > 0;
  useEffect(() => {
    if (!ready) {
      return;
    }
    const target = PAD + state.index * slot + (slot - PILL_W) / 2;
    x.value = x.value === 0 ? target : withSpring(target, springs.slide);
  }, [ready, slot, state.index, x]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const onAddRoute = state.routes[state.index]?.name === 'Add';

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom - 6, space.md) }]}>
      <View
        onLayout={e => setWidth(e.nativeEvent.layout.width)}
        style={[
          styles.bar,
          shadows.lg,
          { backgroundColor: Platform.OS === 'ios' ? c.glassBackground : c.surfaceElevated, borderColor: c.glassBorder, shadowColor: c.shadow },
        ]}
        accessibilityRole="tablist">
        {ready && !onAddRoute ? (
          <Animated.View pointerEvents="none" style={[styles.pill, { backgroundColor: c.surfaceMuted }, pill]} />
        ) : null}
        {state.routes.map((route, index) => {
          if (route.name === 'Add') {
            return (
              <View key={route.key} style={styles.slot}>
                <Tappable
                  onPress={onAdd}
                  tapHaptic
                  scaleTo={0.9}
                  accessibilityRole="button"
                  accessibilityLabel="Add expense"
                  style={[styles.add, shadows.md, { backgroundColor: c.primaryFill, shadowColor: c.shadow, borderColor: c.background }]}
                  pressedStyle={{ backgroundColor: c.primaryPressed }}>
                  <Icon name="plus" color={c.onPrimary} size={26} />
                </Tappable>
              </View>
            );
          }
          const meta = META[route.name];
          const focused = state.index === index;
          const color = focused ? c.link : c.textSecondary;
          const onPress = () => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              haptic.selection();
              navigation.navigate(route.name, route.params);
            }
          };
          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={meta.label}
              style={styles.slot}>
              <View style={styles.iconBox}>
                <TabIcon name={meta.icon} color={color} focused={focused} />
              </View>
              <Text style={[styles.label, { color, fontFamily: focused ? fonts.semibold : fonts.medium }]} numberOfLines={1}>
                {meta.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: space.lg, right: space.lg },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius['2xl'],
    borderWidth: 1,
    paddingHorizontal: PAD,
    height: 68,
  },
  slot: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 56 },
  // Sits behind the icon of the active tab (icon box is 30 tall, 8 below the bar's top padding).
  pill: { position: 'absolute', left: 0, top: 11, width: PILL_W, height: 30, borderRadius: radius.full },
  iconBox: { width: PILL_W, height: 30, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 11, lineHeight: 14 },
  add: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -26,
    borderWidth: 4,
  },
});
