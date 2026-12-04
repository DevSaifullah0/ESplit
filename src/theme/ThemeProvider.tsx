// Single source of theme state. The chosen mode is applied to the whole app
// through Appearance.setColorScheme, so native UI (alerts, keyboards, pickers)
// follows it too, and persisted in the local kv table.
//
// Switching re-renders every screen, which takes a moment. So a switch first
// covers the app with the new theme's background and a spinner, swaps the
// theme underneath, and fades the cover away once the new colours are drawn.
import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Appearance, StyleSheet, useColorScheme, View } from 'react-native';
import { getLocalDb } from '../data/localDb';
import { Colors, dark, light } from './colors';
import { durations } from './motion';

export type ThemeMode = 'system' | 'light' | 'dark';

export type Theme = {
  mode: ThemeMode;
  scheme: 'light' | 'dark';
  colors: Colors;
  setMode: (mode: ThemeMode) => void;
};

const KEY = 'theme_mode';
// Long enough that a fast switch reads as a deliberate step, not a flicker.
const MIN_COVER_MS = 350;

export const ThemeContext = createContext<Theme | null>(null);

async function loadMode(): Promise<ThemeMode> {
  const db = await getLocalDb();
  const { rows } = await db.execute('select value from kv where key = ?', [KEY]);
  const v = rows[0]?.value;
  return v === 'light' || v === 'dark' ? v : 'system';
}

function apply(m: ThemeMode) {
  Appearance.setColorScheme(m === 'system' ? 'unspecified' : m);
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>('system');
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  // The scheme being switched to while the cover is up.
  const [target, setTarget] = useState<'light' | 'dark' | null>(null);
  const cover = useRef(new Animated.Value(0)).current;
  const coveredAt = useRef(0);

  useEffect(() => {
    loadMode()
      .then(m => {
        setModeState(m);
        apply(m);
      })
      .catch(() => {});
  }, []);

  const setMode = useCallback(
    (m: ThemeMode) => {
      const next = m === 'system' ? (Appearance.getColorScheme() === 'dark' ? 'dark' : 'light') : m;
      getLocalDb()
        .then(db => db.execute('insert or replace into kv (key, value) values (?, ?)', [KEY, m]))
        .catch(() => {});
      setModeState(m);
      if (next === scheme) {
        apply(m);
        return;
      }
      setTarget(next);
      Animated.timing(cover, { toValue: 1, duration: durations.fast, useNativeDriver: true }).start(() => {
        coveredAt.current = Date.now();
        apply(m);
      });
    },
    [cover, scheme],
  );

  // The app has re-rendered in the target scheme: lift the cover.
  useEffect(() => {
    if (!target || scheme !== target || !coveredAt.current) {
      return;
    }
    const wait = Math.max(0, MIN_COVER_MS - (Date.now() - coveredAt.current));
    const t = setTimeout(() => {
      Animated.timing(cover, { toValue: 0, duration: durations.base, useNativeDriver: true }).start(() => {
        coveredAt.current = 0;
        setTarget(null);
      });
    }, wait);
    return () => clearTimeout(t);
  }, [scheme, target, cover]);

  // Never leave the app covered if the scheme somehow doesn't change.
  useEffect(() => {
    if (!target) {
      return;
    }
    const t = setTimeout(() => {
      Animated.timing(cover, { toValue: 0, duration: durations.exit, useNativeDriver: true }).start(() => {
        coveredAt.current = 0;
        setTarget(null);
      });
    }, 2500);
    return () => clearTimeout(t);
  }, [target, cover]);

  const value = useMemo<Theme>(
    () => ({ mode, scheme, colors: scheme === 'dark' ? dark : light, setMode }),
    [mode, scheme, setMode],
  );
  const shown = target === 'dark' ? dark : light;
  return (
    <ThemeContext.Provider value={value}>
      <View style={styles.flex}>
        {children}
        {target ? (
          <Animated.View
            style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: shown.background, opacity: cover }]}
            accessibilityLabel={`Switching to ${target} mode`}
            accessibilityLiveRegion="polite">
            <ActivityIndicator size="large" color={shown.link} />
          </Animated.View>
        ) : null}
      </View>
    </ThemeContext.Provider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  cover: { alignItems: 'center', justifyContent: 'center' },
});
