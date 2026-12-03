import type { ViewStyle } from 'react-native';

/** Soft, diffuse elevation; colour comes from the theme's `shadow` token. */
export const shadows = {
  sm: { shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 6, elevation: 1 },
  md: { shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.08, shadowRadius: 20, elevation: 3 },
  lg: { shadowOffset: { width: 0, height: 16 }, shadowOpacity: 0.16, shadowRadius: 32, elevation: 8 },
} satisfies Record<string, ViewStyle>;
