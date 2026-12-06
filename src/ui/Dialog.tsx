// The app's own confirm/notice dialog, drawn in the current theme instead of
// the system alert. showDialog() takes the same arguments as Alert.alert, so
// call sites read the same; DialogHost (mounted once in App) renders it.
import React, { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Reanimated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { fonts, minTouch, radius, shadows, space, type, useColors } from '../theme';
import { haptic } from './haptics';
import { useDirection } from '../i18n';
import { t } from '../i18n/t';

export type DialogButton = { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void };
type Spec = { title: string; message?: string; buttons: DialogButton[] };

let present: ((s: Spec) => void) | null = null;

/** Shows a themed dialog. Same shape as Alert.alert(title, message, buttons). */
export function showDialog(title: string, message?: string, buttons?: DialogButton[]) {
  const list = buttons?.length ? buttons : [{ text: t('OK') }];
  if (present) {
    present({ title, message, buttons: list });
  } else {
    Alert.alert(title, message, list);
  }
}

export function DialogHost() {
  const c = useColors();
  const direction = useDirection();
  const [queue, setQueue] = useState<Spec[]>([]);
  useEffect(() => {
    present = s => setQueue(q => [...q, s]);
    return () => {
      present = null;
    };
  }, []);
  const spec = queue[0];

  const close = (b?: DialogButton) => {
    setQueue(q => q.slice(1));
    // After the dialog is gone, so a follow-up dialog or navigation isn't covered.
    if (b?.onPress) {
      setTimeout(b.onPress, 0);
    }
  };
  // Back button and tapping outside choose Cancel; a dialog without one needs a button.
  const cancel = spec?.buttons.find(b => b.style === 'cancel') ?? (spec?.buttons.length === 1 ? spec.buttons[0] : undefined);

  useEffect(() => {
    if (spec?.buttons.some(b => b.style === 'destructive')) {
      haptic.warning();
    }
  }, [spec]);

  if (!spec) {
    return null;
  }
  // Two buttons sit side by side (cancel first); more, or long labels, stack.
  const ordered = [...spec.buttons.filter(b => b.style === 'cancel'), ...spec.buttons.filter(b => b.style !== 'cancel')];
  const row = ordered.length === 2 && ordered.every(b => b.text.length <= 14);

  return (
    <Modal
      transparent
      visible
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => cancel && close(cancel)}>
      <Pressable style={[styles.backdrop, { backgroundColor: c.overlay, direction }]} onPress={() => cancel && close(cancel)} accessible={false}>
        <Reanimated.View
          key={spec.title + (spec.message ?? '')}
          entering={ZoomIn.springify().damping(18).stiffness(260).mass(0.6)}
          style={[styles.card, shadows.lg, { backgroundColor: c.surfaceElevated, borderColor: c.border, shadowColor: c.shadow }]}
          accessibilityViewIsModal
          onStartShouldSetResponder={() => true}>
          <Reanimated.View entering={FadeIn.duration(160)} style={styles.copy}>
            <Text style={[type.title2, { color: c.textPrimary }]} accessibilityRole="header">
              {spec.title}
            </Text>
            {spec.message ? <Text style={[type.callout, { color: c.textSecondary }]}>{spec.message}</Text> : null}
          </Reanimated.View>
          <View style={row ? styles.row : styles.stack}>
            {(row ? ordered : [...ordered.filter(b => b.style !== 'cancel'), ...ordered.filter(b => b.style === 'cancel')]).map(b => {
              const bg = b.style === 'cancel' ? c.surfaceMuted : b.style === 'destructive' ? c.danger : c.primaryFill;
              const fg = b.style === 'cancel' ? c.textPrimary : c.onPrimary;
              return (
                <Pressable
                  key={b.text}
                  onPress={() => {
                    haptic.selection();
                    close(b);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={b.text}
                  style={({ pressed }) => [styles.button, row && styles.flex, { backgroundColor: bg, opacity: pressed ? 0.82 : 1 }]}>
                  <Text style={[type.headline, { color: fg, fontFamily: fonts.semibold }]} numberOfLines={1}>
                    {b.text}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Reanimated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space['2xl'] },
  card: { width: '100%', maxWidth: 400, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: space.xl, gap: space.xl },
  copy: { gap: space.sm },
  row: { flexDirection: 'row', gap: space.sm },
  stack: { gap: space.sm },
  flex: { flex: 1 },
  button: { minHeight: minTouch + 4, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
});
