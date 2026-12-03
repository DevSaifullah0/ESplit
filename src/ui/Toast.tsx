// Brief, non-blocking confirmation after an action ("Payment recorded",
// "Saved on this phone"). Never steals focus: it is announced politely and
// ignores touches, so it can't cover or block anything. One at a time.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text } from 'react-native';
import ReAnimated, { ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, shadows, space, type, useColors } from '../theme';
import { haptic } from './haptics';
import { Icon, IconName } from './Icon';

type ToastKind = 'success' | 'pending';
type Toast = { id: number; text: string; kind: ToastKind };

const VISIBLE_MS = 3500;
const ICONS: Record<ToastKind, IconName> = { success: 'check', pending: 'cloud' };

const Ctx = createContext<((text: string, kind?: ToastKind) => void) | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const seq = useRef(0);
  const show = useCallback((text: string, kind: ToastKind = 'success') => {
    seq.current += 1;
    setToast({ id: seq.current, text, kind });
    AccessibilityInfo.announceForAccessibility(text);
    if (kind === 'success') {
      haptic.success();
    }
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      {toast ? <ToastView key={toast.id} toast={toast} onDone={() => setToast(t => (t?.id === toast.id ? null : t))} /> : null}
    </Ctx.Provider>
  );
}

function ToastView({ toast, onDone }: { toast: Toast; onDone: () => void }) {
  const c = useColors();
  const top = useSafeAreaInsets().top;
  const anim = useRef(new Animated.Value(0)).current;
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    AccessibilityInfo.isReduceMotionEnabled().then(reduce => {
      if (!alive) {
        return;
      }
      Animated.timing(anim, { toValue: 1, duration: reduce ? 0 : 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      timer = setTimeout(() => {
        Animated.timing(anim, { toValue: 0, duration: reduce ? 0 : 160, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(
          () => alive && done.current(),
        );
      }, VISIBLE_MS);
    });
    return () => {
      alive = false;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [anim]);

  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] });
  return (
    <Animated.View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[
        styles.toast,
        shadows.md,
        { top: top + space.sm, backgroundColor: c.inverseSurface, shadowColor: c.shadow, opacity: anim, transform: [{ translateY }] },
      ]}>
      <ReAnimated.View entering={ZoomIn.delay(120).springify().damping(14)}>
        <Icon name={ICONS[toast.kind]} color={c.onInverse} size={20} />
      </ReAnimated.View>
      <Text style={[type.callout, styles.text, { color: c.onInverse }]}>{toast.text}</Text>
    </Animated.View>
  );
}

/** Shows a confirmation toast. Text should name what happened, e.g. "Payment recorded". */
export function useToast(): (text: string, kind?: ToastKind) => void {
  const show = useContext(Ctx);
  return useMemo(() => show ?? (() => {}), [show]);
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.md,
  },
  text: { flex: 1 },
});
