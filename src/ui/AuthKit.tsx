// Building blocks for the sign-in, sign-up, verify and reset screens: a branded
// scaffold (soft emerald wash, split-coin mark, large title), a six-cell code
// input, and live password requirements. Everything reads theme tokens so
// light and dark stay paired.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, Text, TextInput, TextInputInstance, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { brand, fonts, minTouch, radius, shadows, space, tabular, type, useColors, useTheme } from '../theme';
import { Banner, Check } from './components';
import { haptic } from './haptics';
import { Tappable } from './Tappable';
import { Icon, IconName } from './Icon';
import { LogoMark } from './Logo';
import { easeOut, Reveal, shake, useReducedMotion } from './Motion';
import { richParts, t } from '../i18n/t';

/** A soft mint light pooling from the top corner: the Welcome gradient, quietened for forms. */
export function Wash() {
  const { scheme } = useTheme();
  const darkMode = scheme === 'dark';
  return (
    <Svg style={styles.wash} accessible={false} pointerEvents="none">
      <Defs>
        <RadialGradient id="a" cx="0.92" cy="0" r="0.85">
          <Stop offset="0" stopColor={brand.mint} stopOpacity={darkMode ? 0.16 : 0.2} />
          <Stop offset="1" stopColor={brand.mint} stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id="b" cx="0" cy="0.1" r="0.7">
          <Stop offset="0" stopColor={brand.emerald} stopOpacity={darkMode ? 0.1 : 0.07} />
          <Stop offset="1" stopColor={brand.emerald} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#a)" />
      <Rect width="100%" height="100%" fill="url(#b)" />
    </Svg>
  );
}

function BackButton({ onPress }: { onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('Back')}
      hitSlop={6}
      style={({ pressed }) => [
        styles.back,
        shadows.sm,
        { backgroundColor: c.surface, borderColor: c.border, shadowColor: c.shadow },
        pressed && styles.pressed,
      ]}>
      <Icon name="back" color={c.textPrimary} size={22} />
    </Pressable>
  );
}

/** Round tonal badge for screens about a message rather than the brand (verify, reset). */
function Badge({ icon }: { icon: IconName }) {
  const c = useColors();
  return (
    <View style={[styles.badge, shadows.md, { backgroundColor: c.surface, borderColor: c.border, shadowColor: c.shadow }]}>
      <Icon name={icon} color={c.secondary} size={30} />
    </View>
  );
}

export function AuthScaffold({
  title,
  subtitle,
  onBack,
  badge,
  error,
  notice,
  footer,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  onBack?: () => void;
  /** Replaces the split coin with a message icon. */
  badge?: IconName;
  error?: string | null;
  notice?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const c = useColors();
  const { scheme } = useTheme();
  const items = React.Children.toArray(children);
  return (
    <View style={[styles.flex, { backgroundColor: c.background }]}>
      <Wash />
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}>
          <View style={styles.topBar}>{onBack ? <BackButton onPress={onBack} /> : null}</View>
          <Reveal>
            {badge ? <Badge icon={badge} /> : <LogoMark size={44} tone={scheme === 'dark' ? 'onDark' : 'onLight'} />}
          </Reveal>
          <Reveal order={1} style={styles.heading}>
            <Text style={[styles.title, { color: c.textPrimary }]} accessibilityRole="header">
              {title}
            </Text>
            {subtitle ? <Text style={[type.body, { color: c.textSecondary }]}>{subtitle}</Text> : null}
          </Reveal>
          {notice}
          {error ? (
            <Reveal key={error} distance={6}>
              <Banner icon="alert" tone="error" text={error} />
            </Reveal>
          ) : null}
          <View style={styles.form}>
            {items.map((child, i) => (
              <Reveal key={(child as React.ReactElement).key ?? i} order={i + 2}>
                {child}
              </Reveal>
            ))}
          </View>
          <View style={styles.flex} />
          {footer ? <Reveal order={items.length + 2}>{footer}</Reveal> : null}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

// ---------------------------------------------------------------- sign in / sign up

export type EntryMode = 'signIn' | 'signUp';

/** Back button for the dark brand panel. */
function HeroBack({ onPress }: { onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('Back')}
      hitSlop={6}
      style={({ pressed }) => [styles.back, styles.heroBack, pressed && styles.pressed]}>
      <Icon name="back" color={c.onHero} size={22} />
    </Pressable>
  );
}

/** "Sign in | Create account": two tabs at the head of the form sheet. */
function EntryTabs({ mode, onSwitch }: { mode: EntryMode; onSwitch: (to: EntryMode) => void }) {
  const c = useColors();
  // The selected tab is always the lighter one, as on a native segmented control.
  const dark = useTheme().scheme === 'dark';
  const track = dark ? c.surface : c.surfaceMuted;
  const thumb = dark ? c.surfaceMuted : c.surface;
  const tabs: { key: EntryMode; label: string }[] = [
    { key: 'signIn', label: t('Sign in') },
    { key: 'signUp', label: t('Create account') },
  ];
  return (
    <View style={[styles.tabs, { backgroundColor: track }]} accessibilityRole="tablist">
      {tabs.map(t => {
        const on = t.key === mode;
        return (
          <Pressable
            key={t.key}
            onPress={() => !on && onSwitch(t.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[styles.tab, on && [shadows.sm, { backgroundColor: thumb, shadowColor: c.shadow }]]}>
            <Text style={[type.callout, { color: on ? c.textPrimary : c.textSecondary, fontFamily: on ? fonts.semibold : fonts.medium }]}>
              {t.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * The way into the app. The Welcome screen's deep-emerald brand panel carries
 * the coin and the greeting; the form rises over it on a sheet that follows the
 * light/dark theme, headed by Sign in / Create account tabs.
 */
export function AuthEntry({
  mode,
  title,
  subtitle,
  onBack,
  onSwitch,
  error,
  notice,
  children,
}: {
  mode: EntryMode;
  title: string;
  subtitle: string;
  onBack?: () => void;
  onSwitch: (to: EntryMode) => void;
  error?: string | null;
  notice?: React.ReactNode;
  children: React.ReactNode;
}) {
  const c = useColors();
  const items = React.Children.toArray(children);
  return (
    <View style={[styles.flex, { backgroundColor: c.background }]}>
      <ScrollView
        contentContainerStyle={styles.entry}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <Svg style={StyleSheet.absoluteFill} accessible={false} pointerEvents="none">
            <Defs>
              <LinearGradient id="entryV" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={c.heroFrom} />
                <Stop offset="1" stopColor={brand.deepEmerald} />
              </LinearGradient>
              <RadialGradient id="entryGlow" cx="0.88" cy="0.05" r="0.95">
                <Stop offset="0" stopColor={brand.mint} stopOpacity={0.24} />
                <Stop offset="1" stopColor={brand.mint} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#entryV)" />
            <Rect width="100%" height="100%" fill="url(#entryGlow)" />
          </Svg>
          <SafeAreaView edges={['top']} style={styles.heroInner}>
            <View style={styles.topBar}>{onBack ? <HeroBack onPress={onBack} /> : null}</View>
            <Reveal>
              <LogoMark size={52} tone="onDark" />
            </Reveal>
            <Reveal order={1} style={styles.heading}>
              <Text style={[styles.title, { color: c.onHero }]} accessibilityRole="header">
                {title}
              </Text>
              <Text style={[type.body, { color: c.onHeroSecondary }]}>{subtitle}</Text>
            </Reveal>
          </SafeAreaView>
        </View>

        <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: c.background }]}>
          <Reveal order={2}>
            <EntryTabs mode={mode} onSwitch={onSwitch} />
          </Reveal>
          {notice}
          {error ? (
            <Reveal key={error} distance={6}>
              <Banner icon="alert" tone="error" text={error} />
            </Reveal>
          ) : null}
          <View style={styles.form}>
            {items.map((child, i) => (
              <Reveal key={(child as React.ReactElement).key ?? i} order={i + 3}>
                {child}
              </Reveal>
            ))}
          </View>
        </SafeAreaView>
      </ScrollView>
    </View>
  );
}

/** "New to ESplit? Create an account": quiet lead-in, emphasised action, one target. */
export function SwitchLink({ lead, action, onPress }: { lead: string; action: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${lead} ${action}`}
      style={({ pressed }) => [styles.switch, pressed && styles.dim]}>
      <Text style={[type.callout, styles.center, { color: c.textSecondary }]}>
        {lead} <Text style={{ color: c.link, fontFamily: fonts.semibold }}>{action}</Text>
      </Text>
    </Pressable>
  );
}

/**
 * Required agreement on sign-up. The box toggles from anywhere on the row;
 * the two document names open them.
 */
export function AgreeTerms({ agreed, onChange, error, onOpen }: {
  agreed: boolean;
  onChange: (agreed: boolean) => void;
  error?: string | null;
  onOpen: (doc: 'terms' | 'privacy') => void;
}) {
  const c = useColors();
  const link = { color: c.link, fontFamily: fonts.semibold };
  return (
    <View style={styles.agreeWrap}>
      <Pressable
        onPress={() => {
          haptic.selection();
          onChange(!agreed);
        }}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: agreed }}
        accessibilityLabel={t('I agree to the Terms of Service and Privacy Policy')}
        style={styles.agree}>
        <Check on={agreed} color={c.primaryFill} invalid={!!error} />
        <Text style={[type.callout, styles.flex, { color: c.textSecondary }]}>
          {richParts(t('I agree to the [Terms of Service] and [Privacy Policy]')).map((p, i) =>
            typeof p === 'string' ? (
              p
            ) : (
              <Text key={i} style={link} accessibilityRole="link" onPress={() => onOpen(p.link === 0 ? 'terms' : 'privacy')} suppressHighlighting={false}>
                {p.text}
              </Text>
            ),
          )}
        </Text>
      </Pressable>
      {error ? <Text style={[type.footnote, { color: c.danger }]} accessibilityLiveRegion="polite">{error}</Text> : null}
    </View>
  );
}

/** Right-aligned text action inside a form ("Forgot password?"). */
export function InlineAction({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={4}
      style={({ pressed }) => [styles.inline, pressed && styles.dim]}>
      <Text style={[type.callout, { color: disabled ? c.textSecondary : c.link, fontFamily: fonts.semibold }]}>{label}</Text>
    </Pressable>
  );
}

// ---------------------------------------------------------------- code input

const CODE_LENGTH = 6;

function Cell({ digit, active, invalid }: { digit: string; active: boolean; invalid: boolean }) {
  const c = useColors();
  const reduce = useReducedMotion();
  const pop = useRef(new Animated.Value(1)).current;
  const caret = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!digit || reduce) {
      return;
    }
    pop.setValue(0.82);
    Animated.timing(pop, { toValue: 1, duration: 220, easing: easeOut, useNativeDriver: true }).start();
  }, [digit, pop, reduce]);

  useEffect(() => {
    if (!active || reduce) {
      caret.setValue(1);
      return;
    }
    const blink = Animated.loop(
      Animated.sequence([
        Animated.timing(caret, { toValue: 0, duration: 450, delay: 350, useNativeDriver: true }),
        Animated.timing(caret, { toValue: 1, duration: 200, useNativeDriver: true }),
      ]),
    );
    blink.start();
    return () => blink.stop();
  }, [active, caret, reduce]);

  const border = invalid ? c.danger : active ? c.secondary : digit ? c.textSecondary : c.border;
  return (
    <View
      style={[
        styles.cell,
        { backgroundColor: c.surface, borderColor: border, borderWidth: active || invalid ? 1.5 : 1 },
        active && !invalid && [shadows.sm, { shadowColor: c.secondary }],
      ]}>
      {digit ? (
        <Animated.Text style={[styles.digit, tabular, { color: c.textPrimary, transform: [{ scale: pop }] }]} allowFontScaling={false}>
          {digit}
        </Animated.Text>
      ) : active ? (
        <Animated.View style={[styles.caret, { backgroundColor: c.secondary, opacity: caret }]} />
      ) : null}
    </View>
  );
}

/**
 * Six boxes over one real TextInput, so paste and the platform's one-time-code
 * autofill keep working. Calls `onComplete` once the sixth digit lands;
 * `failures` increments on each rejected code to shake the row.
 */
export function CodeInput({
  label,
  value,
  onChange,
  onComplete,
  failures = 0,
  invalid = false,
  autoFocus = true,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  failures?: number;
  invalid?: boolean;
  autoFocus?: boolean;
}) {
  const c = useColors();
  const reduce = useReducedMotion();
  const input = useRef<TextInputInstance>(null);
  const offset = useRef(new Animated.Value(0)).current;
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (failures > 0) {
      shake(offset, reduce);
    }
  }, [failures, offset, reduce]);

  const digits = value.split('');
  return (
    <View style={styles.codeWrap}>
      <Text style={[type.label, { color: invalid ? c.danger : c.textSecondary }]}>{label}</Text>
      <Pressable onPress={() => input.current?.focus()} accessible={false}>
        <Animated.View
          style={[styles.cells, { transform: [{ translateX: offset }] }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <Cell
              key={i}
              digit={digits[i] ?? ''}
              active={focused && i === Math.min(value.length, CODE_LENGTH - 1) && value.length < CODE_LENGTH}
              invalid={invalid}
            />
          ))}
        </Animated.View>
        <TextInput
          ref={input}
          value={value}
          onChangeText={t => {
            const next = t.replace(/\D/g, '').slice(0, CODE_LENGTH);
            onChange(next);
            if (next.length === CODE_LENGTH && next !== value) {
              onComplete?.(next);
            }
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoFocus={autoFocus}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={CODE_LENGTH}
          caretHidden
          contextMenuHidden={false}
          accessibilityLabel={label}
          accessibilityHint={`${CODE_LENGTH} digits`}
          style={styles.hiddenInput}
        />
      </Pressable>
    </View>
  );
}

// ---------------------------------------------------------------- password rules

/** Requirements that tick themselves off as the user types. */
export function PasswordChecks({ rules }: { rules: { label: string; met: boolean }[] }) {
  const c = useColors();
  return (
    <View style={styles.rules}>
      {rules.map(r => (
        <View
          key={r.label}
          style={styles.rule}
          accessible
          accessibilityLabel={`${r.label}: ${r.met ? t('done') : t('not yet')}`}>
          <View style={[styles.ruleDot, { backgroundColor: r.met ? c.success : 'transparent', borderColor: r.met ? c.success : c.rail }]}>
            {r.met ? <Icon name="check" color={c.onPrimary} size={12} /> : null}
          </View>
          <Text style={[type.footnote, { color: r.met ? c.textPrimary : c.textSecondary }]}>{r.label}</Text>
        </View>
      ))}
    </View>
  );
}

/** How far the form sheet rises over the brand panel. */
const SHEET_OVERLAP = 28;

/** "Continue with Google", with Google's own G mark as their branding rules ask. */
export function GoogleButton({ onPress, busy, disabled }: { onPress: () => void; busy?: boolean; disabled?: boolean }) {
  const c = useColors();
  const off = disabled || busy;
  return (
    <Tappable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={t('Continue with Google')}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      style={[styles.google, { backgroundColor: c.surface, borderColor: c.border, opacity: off ? 0.45 : 1 }]}
      pressedStyle={{ backgroundColor: c.surfaceMuted }}>
      {busy ? (
        <ActivityIndicator color={c.textPrimary} />
      ) : (
        <Svg width={20} height={20} viewBox="0 0 48 48" accessible={false}>
          <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </Svg>
      )}
      <Text style={[type.headline, { color: c.textPrimary }]} numberOfLines={1}>
        {t('Continue with Google')}
      </Text>
    </Tappable>
  );
}

const styles = StyleSheet.create({
  google: {
    minHeight: 54,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space['2xl'],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  wash: { position: 'absolute', top: 0, left: 0, right: 0, height: 420 },
  content: { flexGrow: 1, paddingHorizontal: space['2xl'], paddingBottom: space.lg, gap: space.xl },
  topBar: { minHeight: minTouch, justifyContent: 'center', marginTop: space.sm },
  back: {
    width: minTouch,
    height: minTouch,
    borderRadius: minTouch / 2,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { transform: [{ scale: 0.94 }] },
  dim: { opacity: 0.6 },
  badge: {
    width: 64,
    height: 64,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heading: { gap: space.sm, marginBottom: space.xs },
  title: { ...type.largeTitle, fontSize: 32, lineHeight: 38, letterSpacing: -0.9 },
  form: { gap: space.lg },
  entry: { flexGrow: 1 },
  hero: { overflow: 'hidden' },
  heroInner: { paddingHorizontal: space['2xl'], paddingBottom: space['2xl'] + SHEET_OVERLAP, gap: space.lg },
  heroBack: { backgroundColor: '#FFFFFF1F', borderColor: '#FFFFFF2E' },
  sheet: {
    flexGrow: 1,
    marginTop: -SHEET_OVERLAP,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: space['2xl'],
    paddingTop: space.xl,
    paddingBottom: space.lg,
    gap: space.xl,
  },
  tabs: { flexDirection: 'row', padding: 4, borderRadius: radius.lg, gap: 4 },
  tab: { flex: 1, minHeight: minTouch, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  switch: { minHeight: minTouch + 4, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  agreeWrap: { gap: space.xs },
  agree: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: minTouch },
  inline: { minHeight: minTouch, alignSelf: 'flex-end', justifyContent: 'center', marginTop: -space.sm },
  codeWrap: { gap: space.xs + 2 },
  cells: { flexDirection: 'row', gap: space.sm },
  cell: { flex: 1, height: 60, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  digit: { fontFamily: fonts.semibold, fontSize: 26 },
  caret: { width: 2, height: 26, borderRadius: 1 },
  hiddenInput: { ...StyleSheet.absoluteFill, opacity: 0.02, color: 'transparent' },
  rules: { gap: space.sm, marginTop: -space.xs },
  rule: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  ruleDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
