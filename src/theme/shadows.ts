import type { ViewStyle } from 'react-native';

// Soft, diffuse elevation in two layers: a tight contact shadow for an edge and
// a wide one for lift, tinted midnight emerald (#0B2A22) rather than black.
// `boxShadow` renders the same on Android and iOS; the older shadow* props are
// iOS-only and Android's `elevation` can't be softened, which is why cards
// used to look flat on Android. On dark grounds these fade out on their own,
// and surfaces separate by tone instead.
const ink = (a: number) => `rgba(11, 42, 34, ${a})`;

export const shadows = {
  /** Cards, list groups, tiles, buttons. */
  sm: { boxShadow: `0 1px 3px ${ink(0.08)}, 0 6px 18px ${ink(0.10)}` },
  /** Floating controls: toasts, the Add button, sticky bars. */
  md: { boxShadow: `0 2px 6px ${ink(0.07)}, 0 12px 28px ${ink(0.11)}` },
  /** The hero card and the tab bar. */
  lg: { boxShadow: `0 4px 10px ${ink(0.08)}, 0 20px 44px ${ink(0.16)}` },
} satisfies Record<string, ViewStyle>;
