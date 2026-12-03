// Single source of theme state. The chosen mode is applied to the whole app
// through Appearance.setColorScheme, so native UI (alerts, keyboards, pickers)
// follows it too, and persisted in the local kv table.
import React, { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import { getLocalDb } from '../data/localDb';
import { Colors, dark, light } from './colors';

export type ThemeMode = 'system' | 'light' | 'dark';

export type Theme = {
  mode: ThemeMode;
  scheme: 'light' | 'dark';
  colors: Colors;
  setMode: (mode: ThemeMode) => void;
};

const KEY = 'theme_mode';

export const ThemeContext = createContext<Theme | null>(null);

async function loadMode(): Promise<ThemeMode> {
  const db = await getLocalDb();
  const { rows } = await db.execute('select value from kv where key = ?', [KEY]);
  const v = rows[0]?.value;
  return v === 'light' || v === 'dark' ? v : 'system';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>('system');
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';

  useEffect(() => {
    loadMode()
      .then(m => {
        setModeState(m);
        Appearance.setColorScheme(m === 'system' ? 'unspecified' : m);
      })
      .catch(() => {});
  }, []);

  const setMode = useCallback((m: ThemeMode) => {
    setModeState(m);
    Appearance.setColorScheme(m === 'system' ? 'unspecified' : m);
    getLocalDb()
      .then(db => db.execute('insert or replace into kv (key, value) values (?, ?)', [KEY, m]))
      .catch(() => {});
  }, []);

  const value = useMemo<Theme>(
    () => ({ mode, scheme, colors: scheme === 'dark' ? dark : light, setMode }),
    [mode, scheme, setMode],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
