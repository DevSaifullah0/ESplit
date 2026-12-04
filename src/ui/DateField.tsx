import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import ReAnimated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { monthGrid } from '../domain/calendar';
import { localDate } from '../state/ids';
import { fonts, minTouch, radius, space, tabular, type, useColors } from '../theme';
import { haptic } from './haptics';
import { Icon } from './Icon';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function parts(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m: m - 1, d };
}

function spoken(iso: string): string {
  const { y, m, d } = parts(iso);
  const weekday = WEEKDAYS[(new Date(y, m, d).getDay() + 6) % 7];
  return `${weekday}, ${d} ${MONTHS[m].slice(0, 3)} ${y}`;
}

/**
 * Expense date: a field showing the chosen day that opens a month calendar
 * in place. Future days are off; an expense is something already paid.
 */
export function DateField({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const c = useColors();
  const today = localDate();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(() => parts(value || today));
  const relative = value === today ? 'Today' : value === localDate(-1) ? 'Yesterday' : null;

  const toggle = () => {
    if (!open) {
      setShown(parts(value || today));
    }
    setOpen(o => !o);
  };
  const step = (delta: number) => setShown(s => ({ ...s, m: (s.m + delta + 12) % 12, y: s.y + Math.floor((s.m + delta) / 12) }));
  const t = parts(today);
  const atCurrentMonth = shown.y === t.y && shown.m === t.m;

  return (
    <View style={styles.wrap}>
      <Text style={[type.label, { color: c.textSecondary }]}>Date</Text>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={`Date, ${spoken(value)}`}
        accessibilityHint={open ? 'Closes the calendar' : 'Opens a calendar to pick the day'}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [
          styles.field,
          { backgroundColor: c.surface, borderColor: open ? c.secondary : c.border },
          pressed && { opacity: 0.7 },
        ]}>
        <Icon name="calendar" color={open ? c.secondary : c.textSecondary} size={20} />
        <Text style={[type.body, { color: c.textPrimary, flex: 1 }]} numberOfLines={1}>
          {relative ? <Text style={{ fontFamily: fonts.semibold }}>{relative} · </Text> : null}
          {spoken(value)}
        </Text>
        <View style={{ transform: [{ rotate: open ? '-90deg' : '90deg' }] }}>
          <Icon name="chevron" color={c.textSecondary} size={18} />
        </View>
      </Pressable>

      {open ? (
        <ReAnimated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)} style={[styles.calendar, { backgroundColor: c.surface, borderColor: c.border }]}>
          <View style={styles.header}>
            <Pressable onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel="Previous month" style={styles.nav}>
              <Icon name="back" color={c.link} size={20} />
            </Pressable>
            <Text style={[type.headline, { color: c.textPrimary }]} accessibilityRole="header">
              {MONTHS[shown.m]} {shown.y}
            </Text>
            <Pressable
              onPress={() => step(1)}
              disabled={atCurrentMonth}
              accessibilityRole="button"
              accessibilityLabel="Next month"
              accessibilityState={{ disabled: atCurrentMonth }}
              style={[styles.nav, atCurrentMonth && styles.off]}>
              <Icon name="chevron" color={c.link} size={20} />
            </Pressable>
          </View>
          <View style={styles.week}>
            {WEEKDAYS.map(w => (
              <Text key={w} style={[type.caption, styles.cell, styles.weekday, { color: c.textSecondary }]} accessibilityElementsHidden importantForAccessibility="no">
                {w.slice(0, 2)}
              </Text>
            ))}
          </View>
          {monthGrid(shown.y, shown.m).map((week, i) => (
            <View key={i} style={styles.week}>
              {week.map((iso, j) => {
                if (!iso) {
                  return <View key={j} style={styles.cell} />;
                }
                const on = iso === value;
                const future = iso > today;
                const isToday = iso === today;
                return (
                  <Pressable
                    key={iso}
                    disabled={future}
                    onPress={() => {
                      haptic.selection();
                      onChange(iso);
                      setOpen(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${spoken(iso)}${isToday ? ', today' : ''}`}
                    accessibilityState={{ selected: on, disabled: future }}
                    style={styles.cell}>
                    <View
                      style={[
                        styles.day,
                        on && { backgroundColor: c.link },
                        !on && isToday && { borderWidth: 1.5, borderColor: c.secondary },
                      ]}>
                      <Text
                        style={[
                          type.callout,
                          tabular,
                          { color: on ? c.onPrimary : c.textPrimary, fontFamily: on || isToday ? fonts.semibold : fonts.regular },
                          future && styles.off,
                        ]}>
                        {parts(iso).d}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </ReAnimated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  field: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.lg, minHeight: 54 },
  calendar: { borderWidth: 1, borderRadius: radius.lg, padding: space.sm, paddingBottom: space.md },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.xs },
  nav: { width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row' },
  cell: { flex: 1, minHeight: minTouch, alignItems: 'center', justifyContent: 'center' },
  weekday: { minHeight: 28, textAlign: 'center' },
  day: { width: 40, height: 40, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.35 },
});
