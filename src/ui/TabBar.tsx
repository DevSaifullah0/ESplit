// Floating bottom navigation: four destinations around a raised Add button.
// The bar is a layered translucent surface; content scrolls beneath it. One
// tinted pill slides to the active destination instead of each tab lighting
// up on its own, so the eye follows the move. The pill is a circle behind the
// active icon, tinted from the link colour so it reads in light and dark.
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
import { useDirection } from '../i18n';
import { t, tk } from '../i18n/t';

const META: Record<string, { icon: IconName; label: string }> = {
  Home: { icon: 'home', label: tk('Home') },
  Groups: { icon: 'users', label: tk('Groups') },
  Insights: { icon: 'chart', label: tk('Insights') },
  Settings: { icon: 'settings', label: tk('Settings') },
};

const CIRCLE = 44;
// The icon's own box; the circle overhangs it by 2 on each side without touching the label.
const ICON_BOX = 40;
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
  // Measured from the start edge; transforms don't mirror, so right-to-left moves the other way.
  const sign = useDirection() === 'rtl' ? -1 : 1;
  const ready = slot > 0;
  useEffect(() => {
    if (!ready) {
      return;
    }
    const target = sign * (PAD + state.index * slot + (slot - CIRCLE) / 2);
    x.value = x.value === 0 ? target : withSpring(target, springs.slide);
  }, [ready, slot, state.index, x, sign]);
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
          <Animated.View pointerEvents="none" style={[styles.pill, { backgroundColor: c.link }, pill]} />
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
                  accessibilityLabel={t('Add expense')}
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
              accessibilityLabel={t(meta.label)}
              style={styles.slot}>
              <View style={styles.iconBox}>
                <TabIcon name={meta.icon} color={color} focused={focused} />
              </View>
              <Text style={[styles.label, { color, fontFamily: focused ? fonts.semibold : fonts.medium }]} numberOfLines={1}>
                {t(meta.label)}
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
  // Sits behind the icon of the active tab, centred on the icon box.
  // Opacity keeps it a tint of the link colour rather than a solid fill.
  pill: { position: 'absolute', start: 0, top: 4, width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, opacity: 0.14 },
  iconBox: { width: CIRCLE, height: ICON_BOX, alignItems: 'center', justifyContent: 'center' },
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
