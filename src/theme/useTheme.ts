import { useContext } from 'react';
import { useColorScheme } from 'react-native';
import { dark, light } from './colors';
import { Theme, ThemeContext } from './ThemeProvider';

/** Theme from the provider; outside it (setup screen, tests) follow the OS. */
export function useTheme(): Theme {
  const ctx = useContext(ThemeContext);
  const os = useColorScheme() === 'dark' ? 'dark' : 'light';
  return ctx ?? { mode: 'system', scheme: os, colors: os === 'dark' ? dark : light, setMode: () => {} };
}

export const useColors = () => useTheme().colors;
