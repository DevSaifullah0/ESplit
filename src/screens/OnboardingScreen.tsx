// First-launch introduction: three steps, each shown with the app's real board
// components and a worked example (Alex paid 100.00 USD for dinner with Sam
// and Riya). Skippable at any point; shown once per device.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatMoney } from '../domain/money';
import type { ScreenProps } from '../navigation/types';
import { markOnboarded } from '../state/prefs';
import { Wash } from '../ui/AuthKit';
import { Icon } from '../ui/Icon';
import { Lockup } from '../ui/Logo';
import { easeOut, useReducedMotion } from '../ui/Motion';
import { BalanceRail, Button, Avatar, RailLegend, Tag } from '../ui/components';
import { fonts, minTouch, radius, shadows, space, tabular, type, useColors } from '../theme';
import { t, tk } from '../i18n';

const ALEX = { id: 'demo-alex', name: 'Alex' };
const SAM = { id: 'demo-sam', name: 'Sam' };
const RIYA = { id: 'demo-riya', name: 'Riya' };
const CUR = 'USD';

function Board({ children }: { children: React.ReactNode }) {
  const c = useColors();
  return (
    <View
      style={[styles.board, shadows.lg, { backgroundColor: c.surface, borderColor: c.border, shadowColor: c.shadow }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {children}
    </View>
  );
}

function SplitExample() {
  const c = useColors();
  // 100.00 split three ways: the extra cent goes to one person, never lost.
  const shares: [typeof ALEX, bigint][] = [[ALEX, 3334n], [SAM, 3333n], [RIYA, 3333n]];
  return (
    <Board>
      <View style={styles.boardHead}>
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: c.textPrimary }]}>{t('Dinner')}</Text>
          <Text style={[type.footnote, { color: c.textSecondary }]}>{t('Paid by {name} · split equally', { name: ALEX.name })}</Text>
        </View>
        <Text style={[type.headline, tabular, { color: c.textPrimary }]}>{formatMoney(10000n, CUR)}</Text>
      </View>
      {shares.map(([p, minor]) => (
        <View key={p.id} style={[styles.line, { borderTopColor: c.border }]}>
          <Avatar userId={p.id} name={p.name} size={28} />
          <Text style={[type.body, { color: c.textPrimary, flex: 1 }]}>{p.name}</Text>
          <Text style={[type.callout, tabular, { color: c.textPrimary }]}>{formatMoney(minor, CUR)}</Text>
        </View>
      ))}
      <View style={[styles.line, { borderTopColor: c.border }]}>
        <Icon name="check" color={c.success} size={18} />
        <Text style={[type.footnote, { color: c.textSecondary, flex: 1 }]}>{t('Shares add up to {amount}', { amount: formatMoney(10000n, CUR) })}</Text>
      </View>
    </Board>
  );
}

function BoardExample() {
  const balances: [typeof ALEX, bigint][] = [[ALEX, 6666n], [SAM, -3333n], [RIYA, -3333n]];
  return (
    <Board>
      <View style={{ paddingTop: space.sm }}>
        {balances.map(([p, net]) => (
          <BalanceRail key={p.id} userId={p.id} name={p.name} net={net} maxAbs={6666n} currency={CUR} you={false} />
        ))}
      </View>
      <RailLegend />
    </Board>
  );
}

function SettleExample() {
  const c = useColors();
  return (
    <Board>
      <View style={styles.boardHead}>
        <Text style={[type.footnote, { color: c.textSecondary, fontFamily: fonts.semibold, flex: 1 }]}>{t('Suggested payment')}</Text>
      </View>
      <View style={styles.transfer}>
        <Avatar userId={SAM.id} name={SAM.name} size={36} />
        <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
          <Text style={[type.headline, tabular, { color: c.textPrimary }]}>{formatMoney(3333n, CUR)}</Text>
          <View style={styles.arrowRow}>
            <View style={[styles.arrow, { backgroundColor: c.rail }]} />
            <View style={styles.arrowHead}>
              <Icon name="chevron" color={c.rail} size={18} />
            </View>
          </View>
          <Text style={[type.footnote, { color: c.textSecondary }]}>{t('{from} pays {to}', { from: SAM.name, to: ALEX.name })}</Text>
        </View>
        <Avatar userId={ALEX.id} name={ALEX.name} size={36} />
      </View>
      <View style={[styles.line, { borderTopColor: c.border }]}>
        <Icon name="offline" color={c.textSecondary} size={20} />
        <View style={{ flex: 1 }}>
          <Text style={[type.body, { color: c.textPrimary }]}>{t('Taxi')}</Text>
          <Text style={[type.footnote, tabular, { color: c.textSecondary }]}>{formatMoney(1800n, CUR)} · added offline</Text>
        </View>
        <Tag label={t('Waiting to sync')} tone="pending" />
      </View>
    </Board>
  );
}

const STEPS = [
  {
    key: 'split',
    title: tk('Add it while you’re still at the table'),
    body: tk('Enter what you paid, then split it equally or by exact amounts. Shares always add up to the last cent.'),
    Art: SplitExample,
  },
  {
    key: 'board',
    title: tk('See who owes whom at a glance'),
    body: tk('Everyone gets a balance line. Left of zero owes, right of zero gets back, and every balance is written out too.'),
    Art: BoardExample,
  },
  {
    key: 'settle',
    title: tk('Settle up, even offline'),
    body: tk('Record cash or bank payments and balances update. ESplit keeps the record; it never moves money. Anything you add offline syncs when you’re back.'),
    Art: SettleExample,
  },
] as const;

type Step = (typeof STEPS)[number];

/**
 * One step. When it becomes the visible page its example card settles in
 * (rise and a slight scale), then the copy follows, so each swipe reads as
 * "here is the thing, here is what it means".
 */
function Page({ step, active, width }: { step: Step; active: boolean; width: number }) {
  const c = useColors();
  const reduce = useReducedMotion();
  const art = useRef(new Animated.Value(0)).current;
  const copy = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) {
      return;
    }
    art.setValue(0);
    copy.setValue(0);
    Animated.stagger(90, [
      Animated.timing(art, { toValue: 1, duration: 620, easing: easeOut, useNativeDriver: true }),
      Animated.timing(copy, { toValue: 1, duration: 480, easing: easeOut, useNativeDriver: true }),
    ]).start();
  }, [active, art, copy]);
  const travel = (v: Animated.Value, d: number) => v.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 0 : d, 0] });
  const scale = art.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 1 : 0.96, 1] });
  return (
    <View style={[styles.page, { width }]}>
      <Animated.View style={[styles.art, { opacity: art, transform: [{ translateY: travel(art, 28) }, { scale }] }]}>
        <step.Art />
      </Animated.View>
      <Animated.View style={[styles.copy, { opacity: copy, transform: [{ translateY: travel(copy, 12) }] }]}>
        <Text style={[styles.title, { color: c.textPrimary }]} accessibilityRole="header">
          {t(step.title)}
        </Text>
        <Text style={[type.body, { color: c.textSecondary }]}>{t(step.body)}</Text>
      </Animated.View>
    </View>
  );
}

/** Progress pill: the current step stretches into a bar. */
function Dot({ on }: { on: boolean }) {
  const c = useColors();
  const w = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(w, { toValue: on ? 1 : 0, duration: 260, easing: easeOut, useNativeDriver: false }).start();
  }, [on, w]);
  return (
    <Animated.View
      style={[
        styles.dot,
        {
          width: w.interpolate({ inputRange: [0, 1], outputRange: [8, 28] }),
          backgroundColor: w.interpolate({ inputRange: [0, 1], outputRange: [c.rail, c.secondary] }),
        },
      ]}
    />
  );
}

export function OnboardingScreen({ navigation }: ScreenProps<'Onboarding'>) {
  const c = useColors();
  const { width } = useWindowDimensions();
  const list = useRef<FlatList<(typeof STEPS)[number]>>(null);
  const [index, setIndex] = useState(0);
  const last = index === STEPS.length - 1;

  const finish = useCallback(
    async (then: 'Welcome' | 'SignUp' | 'SignIn') => {
      await markOnboarded();
      navigation.reset({
        index: then === 'Welcome' ? 0 : 1,
        routes: then === 'Welcome' ? [{ name: 'Welcome' }] : [{ name: 'Welcome' }, { name: then }],
      });
    },
    [navigation],
  );

  const goTo = useCallback(
    async (i: number) => {
      const reduce = await AccessibilityInfo.isReduceMotionEnabled();
      list.current?.scrollToIndex({ index: i, animated: !reduce });
      setIndex(i);
      AccessibilityInfo.announceForAccessibility(`${t('Step {step} of {total}', { step: i + 1, total: STEPS.length })}. ${t(STEPS[i].title)}`);
    },
    [],
  );

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={['top', 'bottom']}>
      <Wash />
      <View style={styles.top}>
        <Lockup size={26} />
        {!last ? (
          <Pressable
            onPress={() => finish('Welcome')}
            accessibilityRole="button"
            accessibilityLabel={t('Skip introduction')}
            hitSlop={8}
            style={styles.skip}>
            <Text style={[type.headline, { color: c.link }]}>{t('Skip')}</Text>
          </Pressable>
        ) : (
          <View style={styles.skip} />
        )}
      </View>

      <FlatList
        ref={list}
        data={STEPS}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        keyExtractor={s => s.key}
        onMomentumScrollEnd={onScrollEnd}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item, index: i }) => <Page step={item} active={i === index} width={width} />}
      />

      <View style={styles.bottom}>
        <View style={styles.dots} accessible accessibilityLabel={t('Step {step} of {total}', { step: index + 1, total: STEPS.length })}>
          {STEPS.map((st, i) => (
            <Dot key={st.key} on={i === index} />
          ))}
        </View>
        {last ? (
          <>
            <Button label={t('Get started')} onPress={() => finish('SignUp')} />
            <Button label={t('I already have an account')} kind="plain" onPress={() => finish('SignIn')} />
          </>
        ) : (
          <Button label={t('Next')} onPress={() => goTo(index + 1)} />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space['2xl'],
    paddingTop: space.sm,
  },
  skip: { minHeight: minTouch, minWidth: minTouch, alignItems: 'flex-end', justifyContent: 'center' },
  page: { flex: 1, paddingHorizontal: space['2xl'] },
  art: { flex: 1, justifyContent: 'center' },
  copy: { gap: space.md, paddingBottom: space.lg },
  title: { ...type.largeTitle, fontSize: 30, lineHeight: 36, letterSpacing: -0.9 },
  board: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, paddingVertical: space.sm },
  boardHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  transfer: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.lg },
  arrowRow: { alignSelf: 'stretch', justifyContent: 'center', marginVertical: space.xs },
  arrow: { height: 2, borderRadius: 1, marginRight: 6 },
  arrowHead: { position: 'absolute', right: -5 },
  bottom: { paddingHorizontal: space['2xl'], paddingBottom: space.md, gap: space.md },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: space.sm, paddingBottom: space.sm },
  dot: { height: 8, borderRadius: 4 },
});
