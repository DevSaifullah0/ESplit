// ESplit UI kit (Midnight Emerald). Every component reads theme tokens through
// useColors(); screens compose these instead of styling from scratch.
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  ScrollViewInstance,
  ScrollViewProps,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import Reanimated, {
  Easing as REasing,
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatMoney } from '../domain/money';
import { useApprox } from '../state/fx';
import {
  AVATAR_DEPARTED, avatarFor, Colors, fonts, minTouch, radius, shadows, space, springs, tabular, type, useColors, useTheme,
} from '../theme';
import { haptic } from './haptics';
import { Tappable } from './Tappable';
import { Icon, IconName } from './Icon';
import { LogoMark } from './Logo';
import { useDirection } from '../i18n';
import { t } from '../i18n/t';

/** Space the floating tab bar occupies above the home indicator. */
export const TAB_BAR_CLEARANCE = 112;

// ---------------------------------------------------------------- layout

/** The screen backdrop: a soft cream-to-mint wash in light mode, solid in dark. Sits behind a screen's content. */
export function Backdrop({ children }: { children: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={[styles.flex, { backgroundColor: c.backdropBottom }]}>
      {c.backdropTop !== c.backdropBottom ? (
        <Svg style={StyleSheet.absoluteFill} accessible={false} pointerEvents="none">
          <Defs>
            <LinearGradient id="backdrop" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={c.backdropTop} />
              <Stop offset="0.55" stopColor={c.backdropTop} stopOpacity={0.6} />
              <Stop offset="1" stopColor={c.backdropBottom} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#backdrop)" />
        </Svg>
      ) : null}
      {children}
    </View>
  );
}

export function Screen({
  children,
  contentStyle,
  tabBar,
  ...rest
}: ScrollViewProps & { contentStyle?: ViewStyle; tabBar?: boolean }) {
  const scroll = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  const height = useRef(0);
  // Where this screen starts in the window (below the header). Keyboard
  // padding is measured from the window, so it needs this offset.
  const frame = useRef<React.ComponentRef<typeof View>>(null);
  const [top, setTop] = useState(0);

  // iOS insets the scroll view for the keyboard and keeps the focused field in
  // view itself. Android draws edge to edge, where adjustResize no longer
  // shrinks the window: pad for the keyboard below, then scroll the focused
  // field into the space that's left.
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      // Give the padding a moment to shrink the scroll view first.
      timer = setTimeout(() => {
        const input = TextInput.State.currentlyFocusedInput();
        const inner = scroll.current?.getInnerViewRef();
        if (!input || !inner) {
          return;
        }
        input.measureLayout(
          inner,
          (_x, y, _w, h) => {
            const seenFrom = offset.current;
            const seenTo = seenFrom + height.current - space.xl;
            if (y < seenFrom || y + h > seenTo) {
              scroll.current?.scrollTo({ y: Math.max(0, y + h - height.current + space['3xl']), animated: true });
            }
          },
          () => {},
        );
      }, 120);
    });
    return () => {
      sub.remove();
      clearTimeout(timer);
    };
  }, []);

  return (
    <View
      ref={frame}
      style={styles.flex}
      onLayout={() => frame.current?.measureInWindow((_x, y) => setTop(y))}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding" enabled={Platform.OS === 'android'} keyboardVerticalOffset={top}>
        <ScrollView
          ref={scroll}
          contentContainerStyle={[
            { padding: space.lg, paddingBottom: tabBar ? TAB_BAR_CLEARANCE : space['5xl'], gap: space['2xl'] },
            contentStyle,
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets
          contentInsetAdjustmentBehavior="automatic"
          scrollEventThrottle={16}
          {...rest}
          onScroll={e => {
            offset.current = e.nativeEvent.contentOffset.y;
            rest.onScroll?.(e);
          }}
          onLayout={e => {
            height.current = e.nativeEvent.layout.height;
            rest.onLayout?.(e);
          }}>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

/** Plain elevated card. */
export function Card({ children, style, padded }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const c = useColors();
  return (
    <View
      style={[
        styles.card,
        shadows.sm,
        { backgroundColor: c.surface, borderColor: c.border, shadowColor: c.shadow },
        padded && styles.cardPadded,
        style,
      ]}>
      {children}
    </View>
  );
}

/** Translucent layered surface. Solid enough to read without blur. */
export function GlassCard({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  return (
    <View
      style={[
        styles.glass,
        shadows.md,
        { backgroundColor: c.glassBackground, borderColor: c.glassBorder, shadowColor: c.shadow },
        style,
      ]}>
      {children}
    </View>
  );
}

/** Deep-emerald hero surface for the most important figure on a screen. */
export function GradientCard({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  return (
    <View style={[styles.hero, shadows.lg, { shadowColor: c.shadow, backgroundColor: c.heroTo }, style]}>
      <Svg style={StyleSheet.absoluteFill} accessible={false}>
        <Defs>
          <LinearGradient id="hero" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={c.heroFrom} />
            <Stop offset="1" stopColor={c.heroTo} />
          </LinearGradient>
          <RadialGradient id="glow" cx="0.92" cy="0.05" r="0.75">
            <Stop offset="0" stopColor={c.heroOwed} stopOpacity={0.22} />
            <Stop offset="1" stopColor={c.heroOwed} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#hero)" />
        <Rect width="100%" height="100%" fill="url(#glow)" />
      </Svg>
      <View style={[styles.heroRule, { backgroundColor: c.heroAccent }]} />
      {children}
    </View>
  );
}

/** Grouped list section (settings-shaped content). */
export function Section({
  title,
  footer,
  action,
  onAction,
  children,
}: {
  title?: string;
  footer?: string;
  action?: string;
  onAction?: () => void;
  children: React.ReactNode;
}) {
  const c = useColors();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View>
      {title ? <SectionHeader title={title} action={action} onAction={onAction} /> : null}
      <Card style={styles.clip}>
        {items.map((child, i) => (
          <View key={i}>
            {i > 0 ? <View style={[styles.hairline, { backgroundColor: c.border }]} /> : null}
            {child}
          </View>
        ))}
      </Card>
      {footer ? <Text style={[type.footnote, styles.sectionFooter, { color: c.textSecondary }]}>{footer}</Text> : null}
    </View>
  );
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const c = useColors();
  return (
    <View style={styles.sectionHead}>
      <Text style={[type.headline, styles.flex, { color: c.textPrimary }]} accessibilityRole="header">
        {title}
      </Text>
      {action && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="button" hitSlop={10} style={styles.sectionAction}>
          <Text style={[type.label, { color: c.link }]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Row({
  title,
  subtitle,
  left,
  right,
  onPress,
  chevron,
  accessibilityLabel,
  accessibilityHint,
  titleStyle,
  checked,
}: {
  title: string;
  subtitle?: string;
  left?: React.ReactNode;
  right?: React.ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  titleStyle?: StyleProp<TextStyle>;
  /** Makes the row a checkbox for screen readers (multi-select lists). */
  checked?: boolean;
}) {
  const c = useColors();
  const body = (
    <>
      {left}
      <View style={styles.rowText}>
        <Text style={[type.body, { color: c.textPrimary, fontFamily: fonts.medium }, titleStyle]}>{title}</Text>
        {subtitle ? <Text style={[type.footnote, { color: c.textSecondary }]}>{subtitle}</Text> : null}
      </View>
      {right}
      {chevron ? <Icon name="chevron" color={c.textSecondary} size={18} /> : null}
    </>
  );
  if (!onPress) {
    return (
      <View style={styles.row} accessible accessibilityLabel={accessibilityLabel}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={checked === undefined ? 'button' : 'checkbox'}
      accessibilityState={checked === undefined ? undefined : { checked }}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      android_ripple={{ color: c.surfaceMuted }}
      style={({ pressed }) => [styles.row, Platform.OS === 'ios' && pressed && { backgroundColor: c.surfaceMuted }]}>
      {body}
    </Pressable>
  );
}

// ---------------------------------------------------------------- people & money

export function Avatar({
  userId,
  name,
  size = 36,
  departed,
  ring,
  photo,
}: {
  userId: string;
  name: string;
  size?: number;
  departed?: boolean;
  /** Signed link to the person's photo; falls back to their initial. */
  photo?: string | null;
  /** Outline colour, for avatars that overlap or sit on a track. */
  ring?: string;
}) {
  const a = departed ? AVATAR_DEPARTED : avatarFor(userId);
  const [broken, setBroken] = useState(false);
  return (
    <View
      style={[
        styles.center,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: a.bg, overflow: 'hidden' },
        ring ? { borderWidth: 2, borderColor: ring } : null,
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {photo && !broken && !departed ? (
        <Image source={{ uri: photo }} style={{ width: size, height: size, borderRadius: size / 2 }} onError={() => setBroken(true)} />
      ) : (
        <Text style={{ color: a.fg, fontSize: size * 0.4, fontFamily: fonts.semibold }} allowFontScaling={false}>
          {(name.trim()[0] ?? '?').toUpperCase()}
        </Text>
      )}
    </View>
  );
}

/** Overlapping avatars, e.g. a group's members. */
export function AvatarStack({ people, max = 4, size = 28, ring }: { people: { id: string; name: string }[]; max?: number; size?: number; ring: string }) {
  const c = useColors();
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <View style={styles.rowDir} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {shown.map((p, i) => (
        <View key={p.id} style={{ marginStart: i === 0 ? 0 : -size * 0.3 }}>
          <Avatar userId={p.id} name={p.name} size={size} ring={ring} />
        </View>
      ))}
      {extra > 0 ? (
        <View
          style={[
            styles.center,
            { marginStart: -size * 0.3, width: size, height: size, borderRadius: size / 2, backgroundColor: c.surfaceMuted, borderWidth: 2, borderColor: ring },
          ]}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: size * 0.36, color: c.textSecondary }} allowFontScaling={false}>
            +{extra}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Direction in words, never colour alone. */
export function describeNet(net: bigint, currency: string, you: boolean): { text: string; tone: 'owe' | 'owed' | 'zero' } {
  if (net === 0n) {
    return { text: you ? t("You're settled up") : t('Settled up'), tone: 'zero' };
  }
  const amount = formatMoney(net < 0n ? -net : net, currency);
  if (net > 0n) {
    return { text: you ? t("You're owed {amount}", { amount }) : t('Gets back {amount}', { amount }), tone: 'owed' };
  }
  return { text: you ? t('You owe {amount}', { amount }) : t('Owes {amount}', { amount }), tone: 'owe' };
}

export function toneColor(c: Colors, tone: 'owe' | 'owed' | 'zero') {
  return tone === 'owe' ? c.danger : tone === 'owed' ? c.success : c.textSecondary;
}

/**
 * One balance rail per member. Zero is the centre line; the member's avatar
 * sits left when they owe and right when they're owed, at a distance
 * proportional to the largest balance in the group.
 */
export function BalanceRail({
  userId,
  name,
  net,
  maxAbs,
  currency,
  you,
  departed,
}: {
  userId: string;
  name: string;
  net: bigint;
  maxAbs: bigint;
  currency: string;
  you: boolean;
  departed?: boolean;
}) {
  const c = useColors();
  const reduce = useReducedMotion();
  const d = describeNet(net, currency, false);
  const frac = maxAbs === 0n ? 0 : Number((net * 1000n) / maxAbs) / 1000; // -1..1
  const est = useApprox(net, currency);
  const label = `${name}${you ? ` (${t('you')})` : ''}${departed ? `, ${t('left the group')}` : ''}: ${d.text}${net !== 0n && est ? `, ${t('about {amount}', { amount: est.slice(2) })}` : ''}`;
  // The bar grows out of the zero line and the avatar travels with its tip,
  // so the direction of each balance reads before the numbers do.
  const [w, setW] = useState(0);
  const grow = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    if (reduce) {
      grow.value = 1;
      return;
    }
    grow.value = 0;
    grow.value = withTiming(1, { duration: 720, easing: REasing.out(REasing.exp) });
  }, [frac, reduce, grow]);
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: grow.value }] }));
  const marker = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - grow.value) * -frac * 0.46 * w }] }));
  return (
    <View style={styles.railRow} accessible accessibilityLabel={label}>
      <View style={styles.railHead}>
        <Text style={[type.callout, styles.shrink, { fontFamily: fonts.semibold, color: departed ? c.textSecondary : c.textPrimary }]} numberOfLines={1}>
          {name}
          {you ? <Text style={{ fontFamily: fonts.regular, color: c.textSecondary }}> (you)</Text> : null}
        </Text>
        <View style={styles.railAmount}>
          <Text style={[type.callout, tabular, { color: toneColor(c, d.tone), fontFamily: fonts.semibold }]}>{d.text}</Text>
          {net !== 0n ? <Approx minor={net} currency={currency} /> : null}
        </View>
      </View>
      <View style={styles.railTrack} onLayout={e => setW(e.nativeEvent.layout.width)}>
        <View style={[styles.railLine, { backgroundColor: c.rail }]} />
        <View style={[styles.railZero, { backgroundColor: c.textSecondary }]} />
        {net !== 0n ? (
          <Reanimated.View
            style={[
              styles.railFill,
              {
                backgroundColor: net > 0n ? c.success : c.danger,
                start: net > 0n ? '50%' : `${50 + frac * 46}%`,
                width: `${Math.abs(frac) * 46}%`,
                transformOrigin: net > 0n ? 'left' : 'right',
              },
              fill,
            ]}
          />
        ) : null}
        <Reanimated.View style={[styles.railMarker, { start: `${50 + frac * 46}%` }, marker]}>
          <Avatar userId={userId} name={name} size={28} departed={departed} ring={c.surface} />
        </Reanimated.View>
      </View>
    </View>
  );
}

export function RailLegend() {
  const c = useColors();
  return (
    <View style={styles.legend} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={[type.caption, { color: c.danger }]}>← {t('owes')}</Text>
      <Text style={[type.caption, styles.legendZero, { color: c.textSecondary }]}>0</Text>
      <Text style={[type.caption, { color: c.success }]}>{t('gets back')} →</Text>
    </View>
  );
}

/** "≈" estimate of an amount in the viewer's currency; renders nothing when not needed. */
export function Approx({ minor, currency, color, style }: { minor: bigint; currency: string; color?: string; style?: StyleProp<TextStyle> }) {
  const c = useColors();
  const text = useApprox(minor, currency);
  return text ? (
    <Text style={[type.caption, tabular, { color: color ?? c.textSecondary }, style]} numberOfLines={1}>
      {text}
    </Text>
  ) : null;
}

export function Amount({ minor, currency, struck, style }: { minor: bigint; currency: string; struck?: boolean; style?: StyleProp<TextStyle> }) {
  const c = useColors();
  return (
    <Text style={[type.headline, tabular, { color: c.textPrimary }, struck && styles.struck, style]} numberOfLines={1}>
      {formatMoney(minor, currency)}
    </Text>
  );
}

// ---------------------------------------------------------------- controls

type ButtonKind = 'primary' | 'secondary' | 'destructive' | 'plain';

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  busy,
  icon,
  accessibilityHint,
  compact,
}: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  busy?: boolean;
  icon?: IconName;
  accessibilityHint?: string;
  compact?: boolean;
}) {
  const c = useColors();
  const bg = kind === 'primary' ? c.primaryFill : kind === 'secondary' ? c.surface : 'transparent';
  const fg = kind === 'primary' ? c.onPrimary : kind === 'destructive' ? c.danger : c.link;
  const off = disabled || busy;
  return (
    <Tappable
      onPress={onPress}
      disabled={off}
      tapHaptic={kind === 'primary'}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      style={[
        styles.button,
        compact && styles.buttonCompact,
        { backgroundColor: bg, opacity: off ? 0.45 : 1 },
        kind === 'secondary' && { borderWidth: 1, borderColor: c.border },
        kind === 'primary' && !off && [shadows.sm, { shadowColor: c.shadow }],
      ]}
      pressedStyle={{ backgroundColor: kind === 'primary' ? c.primaryPressed : kind === 'plain' ? 'transparent' : c.surfaceMuted }}>
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} color={fg} size={20} /> : null}
      <Text style={[type.headline, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Tappable>
  );
}

/** Tonal action with an icon above a short label (quick actions). */
export function ActionTile({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Tappable
      onPress={onPress}
      scaleTo={0.95}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.tile, shadows.sm, { backgroundColor: c.surface, borderColor: c.border, shadowColor: c.shadow }]}>
      <View style={[styles.tileIcon, { backgroundColor: c.surfaceMuted }]}>
        <Icon name={icon} color={c.link} size={20} />
      </View>
      <Text style={[type.label, styles.centerText, { color: c.textPrimary }]} numberOfLines={2}>
        {label}
      </Text>
    </Tappable>
  );
}

export function IconButton({ icon, label, onPress, color }: { icon: IconName; label: string; onPress: () => void; color?: string }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={({ pressed }) => [styles.iconButton, pressed && styles.dim]}>
      <Icon name={icon} color={color ?? c.link} size={22} />
    </Pressable>
  );
}

export function TextField({
  label,
  error,
  helper,
  suffix,
  onFocus,
  onBlur,
  secureToggle,
  secureTextEntry,
  icon,
  ...input
}: TextInputProps & {
  label: string;
  error?: string | null;
  helper?: string;
  suffix?: string;
  /** Adds a show/hide control for password fields. */
  secureToggle?: boolean;
  /** Leading glyph that names the kind of input (auth forms). */
  icon?: IconName;
}) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  // Soft emerald halo that eases in around the focused field.
  const halo = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(halo, {
      toValue: focused && !error ? 1 : 0,
      duration: focused ? 200 : 140,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [focused, error, halo]);
  const tint = error ? c.danger : focused ? c.secondary : c.textSecondary;
  return (
    <View style={styles.fieldWrap}>
      <Text style={[type.label, { color: error ? c.danger : c.textSecondary }]}>{label}</Text>
      <View>
        <Animated.View
          pointerEvents="none"
          style={[styles.fieldHalo, { borderColor: c.secondary, opacity: Animated.multiply(halo, 0.28) }]}
        />
        <View
          style={[
            styles.field,
            { backgroundColor: c.surface, borderColor: error ? c.danger : focused ? c.secondary : c.border },
            focused && !error && styles.fieldFocused,
          ]}>
          {icon ? (
            <View style={styles.fieldIcon}>
              <Icon name={icon} color={tint} size={20} />
            </View>
          ) : null}
          <TextInput
            placeholderTextColor={c.textSecondary}
            selectionColor={c.secondary}
            style={[type.body, styles.fieldInput, { color: c.textPrimary }, suffix ? tabular : null]}
            accessibilityLabel={label}
            accessibilityHint={error ?? helper}
            onFocus={e => {
              setFocused(true);
              onFocus?.(e);
            }}
            onBlur={e => {
              setFocused(false);
              onBlur?.(e);
            }}
            secureTextEntry={secureToggle ? !revealed : secureTextEntry}
            {...input}
          />
          {secureToggle ? (
            <Pressable
              onPress={() => setRevealed(r => !r)}
              accessibilityRole="button"
              accessibilityLabel={revealed ? t('Hide password') : t('Show password')}
              hitSlop={8}
              style={styles.reveal}>
              <Icon name={revealed ? 'eyeOff' : 'eye'} color={c.textSecondary} size={22} />
            </Pressable>
          ) : null}
          {suffix ? <Text style={[type.callout, { color: c.textSecondary, fontFamily: fonts.semibold }]}>{suffix}</Text> : null}
        </View>
      </View>
      {error ? (
        <Text style={[type.footnote, { color: c.danger }]} accessibilityLiveRegion="polite" accessibilityRole="alert">
          {error}
        </Text>
      ) : helper ? (
        <Text style={[type.footnote, { color: c.textSecondary }]}>{helper}</Text>
      ) : null}
    </View>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; icon?: IconName }[];
  onChange: (v: T) => void;
  label: string;
}) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex(o => o.value === value));
  const seg = width > 0 ? (width - 6) / options.length : 0;
  // Measured from the start edge; transforms don't mirror, so right-to-left moves the other way.
  const step = useDirection() === 'rtl' ? -seg : seg;
  // The raised thumb slides to the chosen option instead of jumping.
  const x = useSharedValue(index * step);
  useEffect(() => {
    x.value = withSpring(index * step, springs.slide);
  }, [index, step, x]);
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <View
      style={[styles.segmented, { backgroundColor: c.surfaceMuted }]}
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      accessibilityRole="tablist"
      accessibilityLabel={label}>
      {seg > 0 ? (
        <Reanimated.View
          pointerEvents="none"
          style={[styles.segmentThumb, shadows.sm, { width: seg, backgroundColor: c.surface, shadowColor: c.shadow }, thumb]}
        />
      ) : null}
      {options.map(o => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => {
              if (!on) {
                haptic.selection();
                onChange(o.value);
              }
            }}
            accessibilityRole="tab"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            style={styles.segment}>
            {o.icon ? <Icon name={o.icon} color={on ? c.link : c.textSecondary} size={16} /> : null}
            <Text style={[type.callout, { color: on ? c.textPrimary : c.textSecondary, fontFamily: on ? fonts.semibold : fonts.medium }]}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Horizontally scrolling single-choice chips (filters, currencies). */
export function Chips<T extends string>({ value, options, onChange, label }: { value: T | null; options: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void; label: string }) {
  const c = useColors();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityLabel={label}>
      {options.map(o => {
        const on = o.value === value;
        return (
          <Tappable
            key={o.value}
            onPress={() => {
              if (!on) {
                haptic.selection();
                onChange(o.value);
              }
            }}
            scaleTo={0.94}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={[styles.chip, { backgroundColor: on ? c.primaryFill : c.surface, borderColor: on ? c.primaryFill : c.border }]}>
            {o.icon ? <Icon name={o.icon} color={on ? c.onPrimary : c.textSecondary} size={16} /> : null}
            <Text style={[type.label, { color: on ? c.onPrimary : c.textPrimary }]}>{o.label}</Text>
          </Tappable>
        );
      })}
    </ScrollView>
  );
}

export function Check({ on, color, invalid }: { on: boolean; color: string; invalid?: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.check, { borderColor: on ? color : invalid ? c.danger : c.rail, backgroundColor: on ? color : 'transparent' }]}>
      {on ? (
        <Reanimated.View entering={ZoomIn.springify().damping(14).stiffness(320)}>
          <Icon name="check" color={c.onPrimary} size={16} />
        </Reanimated.View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- states

export function Tag({ label, tone }: { label: string; tone: 'pending' | 'failed' | 'muted' | 'admin' }) {
  const c = useColors();
  const color = tone === 'pending' ? c.warning : tone === 'failed' ? c.danger : tone === 'admin' ? c.link : c.textSecondary;
  return (
    <View style={[styles.tag, { borderColor: color }, tone === 'pending' && styles.dashed]}>
      <Text style={[type.caption, { color }]}>{label}</Text>
    </View>
  );
}

export function Banner({ icon, text, action, onAction, tone = 'info' }: {
  icon: IconName;
  text: string;
  action?: string;
  onAction?: () => void;
  tone?: 'info' | 'error';
}) {
  const c = useColors();
  const bg = tone === 'error' ? c.danger : c.inverseSurface;
  const fg = tone === 'error' ? '#FFFFFF' : c.onInverse;
  return (
    <View style={[styles.banner, { backgroundColor: bg }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Icon name={icon} color={fg} size={20} />
      <Text style={[type.callout, styles.flex, { color: fg }]}>{text}</Text>
      {action && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="button" hitSlop={12} style={styles.bannerAction}>
          <Text style={[type.callout, styles.underline, { color: fg, fontFamily: fonts.bold }]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function EmptyState({
  title,
  body,
  children,
  icon,
  settled,
}: {
  title: string;
  body?: string;
  children?: React.ReactNode;
  icon?: IconName;
  settled?: boolean;
}) {
  const { colors: c, scheme } = useTheme();
  const glyph = icon ?? (settled ? 'check' : undefined);
  return (
    <Reanimated.View style={styles.empty} entering={FadeInDown.duration(420).easing(REasing.out(REasing.exp))}>
      <Reanimated.View
        entering={ZoomIn.delay(80).springify().damping(16)}
        style={[styles.emptyBadge, { backgroundColor: c.surfaceMuted }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        {glyph ? <Icon name={glyph} color={settled ? c.success : c.link} size={28} /> : <LogoMark size={34} tone={scheme === 'dark' ? 'onDark' : 'onLight'} />}
      </Reanimated.View>
      <Text style={[type.title2, styles.centerText, { color: c.textPrimary }]}>{title}</Text>
      {body ? <Text style={[type.callout, styles.centerText, styles.measure, { color: c.textSecondary }]}>{body}</Text> : null}
      {children ? <View style={styles.emptyActions}>{children}</View> : null}
    </Reanimated.View>
  );
}

/**
 * Placeholder block with a soft light sweeping across it while content loads.
 * The sweep stops (and the block stays still) with Reduce Motion on.
 */
export function Skeleton({ height = 16, width = '100%', style }: { height?: number; width?: ViewStyle['width']; style?: StyleProp<ViewStyle> }) {
  const { colors: c, scheme } = useTheme();
  const reduce = useReducedMotion();
  const [w, setW] = useState(0);
  const t = useSharedValue(0);
  useEffect(() => {
    if (reduce || !w) {
      return;
    }
    t.value = withRepeat(withTiming(1, { duration: 1400, easing: REasing.inOut(REasing.quad) }), -1, false);
  }, [reduce, w, t]);
  const sweep = useAnimatedStyle(() => ({ transform: [{ translateX: -w + t.value * w * 2 }] }));
  return (
    <View
      onLayout={e => setW(e.nativeEvent.layout.width)}
      style={[{ height, width, borderRadius: radius.sm, backgroundColor: c.surfaceMuted, overflow: 'hidden' }, style]}>
      {w && !reduce ? (
        <Reanimated.View style={[StyleSheet.absoluteFill, sweep]} pointerEvents="none">
          <Svg width={w} height="100%">
            <Defs>
              <LinearGradient id="sk" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
                <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={scheme === 'dark' ? 0.07 : 0.6} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#sk)" />
          </Svg>
        </Reanimated.View>
      ) : null}
    </View>
  );
}

/** Content-shaped placeholder: a hero, a row of tiles and list rows, so nothing jumps when data lands. */
/**
 * Footer for a paged list: a spinner while the next page loads, a retry when
 * it failed, and a "Show more" button (scrolling near the end also loads).
 */
export function LoadMore({
  more,
  loadingMore,
  error,
  loadMore,
  label,
}: {
  more: boolean;
  loadingMore: boolean;
  error: { userMessage: string } | null;
  loadMore: () => void;
  label: string;
}) {
  const c = useColors();
  if (loadingMore) {
    return (
      <View style={styles.loadMore} accessible accessibilityRole="progressbar" accessibilityLabel={t('Loading more {items}', { items: label })}>
        <ActivityIndicator color={c.link} />
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.loadMore}>
        <Text style={[type.footnote, styles.loadMoreText, { color: c.textSecondary }]}>{error.userMessage}</Text>
        <Button label={t('Try again')} kind="plain" icon="retry" onPress={loadMore} />
      </View>
    );
  }
  return more ? <Button label={t('Show more {items}', { items: label })} kind="plain" onPress={loadMore} /> : null;
}

export function Loading({ label = t('Loading') }: { label?: string }) {
  const top = useSafeAreaInsets().top;
  return (
    <Reanimated.View
      entering={FadeIn.duration(200)}
      style={[styles.loading, { paddingTop: top + space.lg }]}
      accessible
      accessibilityLabel={label}
      accessibilityRole="progressbar">
      <Skeleton height={14} width="32%" />
      <Skeleton height={28} width="55%" style={{ marginTop: -space.sm }} />
      <Skeleton height={168} style={{ borderRadius: radius['2xl'] }} />
      <View style={styles.rowDir}>
        {[0, 1, 2, 3].map(i => (
          <Skeleton key={i} height={92} width="23%" style={{ borderRadius: radius.lg, marginEnd: i < 3 ? '2.66%' : 0 }} />
        ))}
      </View>
      <Skeleton height={18} width="40%" />
      {[0, 1, 2].map(i => (
        <View key={i} style={[styles.rowDir, styles.skRow]}>
          <Skeleton height={40} width={40} style={{ borderRadius: 20 }} />
          <View style={[styles.flex, styles.skLines]}>
            <Skeleton height={14} width="70%" />
            <Skeleton height={12} width="40%" />
          </View>
        </View>
      ))}
    </Reanimated.View>
  );
}

/**
 * Full-screen recoverable failure. Always offers a way forward: retry,
 * a secondary action (usually going back), or both.
 */
export function ErrorState({
  message,
  onRetry,
  title,
  secondaryLabel,
  onSecondary,
}: {
  message: string;
  onRetry?: () => void;
  title?: string;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  const c = useColors();
  return (
    <View style={[styles.center, styles.errorState]} accessibilityRole="alert">
      <View style={[styles.emptyBadge, { backgroundColor: c.surfaceMuted }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Icon name="alert" color={c.danger} size={28} />
      </View>
      {title ? (
        <Text style={[type.title2, styles.centerText, { color: c.textPrimary }]} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <Text style={[type.body, styles.centerText, styles.measure, { color: title ? c.textSecondary : c.textPrimary }]}>{message}</Text>
      <View style={styles.errorActions}>
        {onRetry ? <Button label={t('Try again')} kind="secondary" icon="retry" onPress={onRetry} /> : null}
        {secondaryLabel && onSecondary ? <Button label={secondaryLabel} kind="plain" onPress={onSecondary} /> : null}
      </View>
    </View>
  );
}

export function Body({ children, secondary }: { children: React.ReactNode; secondary?: boolean }) {
  const c = useColors();
  return <Text style={[type.callout, { color: secondary ? c.textSecondary : c.textPrimary }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  rowDir: { flexDirection: 'row' },
  center: { alignItems: 'center', justifyContent: 'center' },
  centerText: { textAlign: 'center' },
  measure: { maxWidth: 320 },
  dim: { opacity: 0.6 },
  underline: { textDecorationLine: 'underline' },
  clip: { overflow: 'hidden' },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  cardPadded: { padding: space.lg },
  glass: { borderRadius: radius.xl, borderWidth: 1 },
  hero: { borderRadius: radius['2xl'], padding: space.xl, overflow: 'hidden', gap: space.md },
  heroRule: { position: 'absolute', top: 0, start: space['2xl'], width: 36, height: 3, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', marginBottom: space.sm, marginHorizontal: space.xs, minHeight: 28 },
  sectionAction: { minHeight: minTouch, justifyContent: 'center' },
  sectionFooter: { marginHorizontal: space.xs, marginTop: space.sm },
  hairline: { height: StyleSheet.hairlineWidth, marginStart: space.lg },
  row: { minHeight: minTouch + 12, paddingHorizontal: space.lg, paddingVertical: space.md, flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowText: { flex: 1, gap: 2 },
  railRow: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  railAmount: { alignItems: 'flex-end' },
  railHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.md, flexWrap: 'wrap' },
  railTrack: { height: 32, justifyContent: 'center' },
  railLine: { position: 'absolute', left: '4%', right: '4%', height: 4, borderRadius: 2 },
  railZero: { position: 'absolute', start: '50%', width: 2, height: 16, marginStart: -1, borderRadius: 1 },
  railFill: { position: 'absolute', height: 4, borderRadius: 2 },
  railMarker: { position: 'absolute', marginStart: -14 },
  legend: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingBottom: space.md },
  // Centred under the rail's zero line regardless of the side labels' widths.
  legendZero: { position: 'absolute', left: 0, right: 0, textAlign: 'center' },
  struck: { textDecorationLine: 'line-through', opacity: 0.6 },
  button: {
    minHeight: 54,
    borderRadius: radius.md,
    paddingHorizontal: space['2xl'],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  buttonCompact: { minHeight: minTouch + 2, paddingHorizontal: space.lg },
  pressed: { transform: [{ scale: 0.98 }] },
  tile: { flex: 1, minHeight: 92, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.md, alignItems: 'center', justifyContent: 'center', gap: space.sm },
  tileIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  iconButton: { minWidth: minTouch, minHeight: minTouch, alignItems: 'center', justifyContent: 'center' },
  loadMore: { alignItems: 'center', gap: space.xs, paddingVertical: space.md },
  loadMoreText: { textAlign: 'center' },
  fieldWrap: { gap: space.xs + 2 },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.lg, minHeight: 54 },
  fieldFocused: { borderWidth: 1.5 },
  fieldHalo: { position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderWidth: 4, borderRadius: radius.md + 4 },
  fieldIcon: { marginEnd: space.md },
  fieldInput: { flex: 1, paddingVertical: space.md },
  segmented: { flexDirection: 'row', borderRadius: radius.md, padding: 3 },
  segment: { flex: 1, flexDirection: 'row', gap: space.xs, minHeight: minTouch, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  segmentThumb: { position: 'absolute', top: 3, bottom: 3, start: 3, borderRadius: radius.sm },
  skRow: { alignItems: 'center', gap: space.md },
  skLines: { gap: space.sm },
  chips: { gap: space.sm },
  chip: { minHeight: 38, paddingHorizontal: space.lg, borderRadius: radius.full, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs + 2 },
  check: { width: 24, height: 24, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  tag: { borderWidth: 1, borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: 2 },
  dashed: { borderStyle: 'dashed' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md },
  bannerAction: { minHeight: minTouch, justifyContent: 'center' },
  empty: { alignItems: 'center', gap: space.md, paddingVertical: space['3xl'], paddingHorizontal: space.lg },
  emptyBadge: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: space.xs },
  emptyActions: { alignSelf: 'stretch', gap: space.sm, marginTop: space.sm },
  loading: { flex: 1, padding: space.lg, gap: space.lg },
  tabHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: -space.sm },
  errorState: { flex: 1, padding: space['2xl'], gap: space.lg },
  errorActions: { alignSelf: 'stretch', gap: space.sm },
  reveal: { minWidth: minTouch, minHeight: minTouch, alignItems: 'center', justifyContent: 'center', marginEnd: -space.sm },
});

/**
 * Root screen of a tab: no navigation bar, a large title drawn in content,
 * and bottom padding that clears the floating tab bar.
 */
export function TabScreen({
  title,
  eyebrow,
  right,
  children,
  ...rest
}: ScrollViewProps & { title: string; eyebrow?: string; right?: React.ReactNode }) {
  const c = useColors();
  const top = useSafeAreaInsets().top;
  return (
    <Screen tabBar contentInsetAdjustmentBehavior="never" contentStyle={{ paddingTop: top + space.md }} {...rest}>
      <View style={styles.tabHead}>
        <View style={styles.flex}>
          {eyebrow ? <Text style={[type.footnote, { color: c.textSecondary }]}>{eyebrow}</Text> : null}
          <Text style={[type.largeTitle, { color: c.textPrimary }]} accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
            {title}
          </Text>
        </View>
        {right}
      </View>
      {children}
    </Screen>
  );
}
