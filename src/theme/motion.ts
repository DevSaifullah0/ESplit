// Shared motion tokens. One rhythm for the whole app: quick feedback, calm
// arrivals, exits faster than entrances. Reanimated layout animations follow
// the system Reduce Motion setting on their own.

/** Spring configs for Reanimated's withSpring. */
export const springs = {
  /** Press-in / press-out on buttons, tiles and cards. */
  press: { damping: 18, stiffness: 420, mass: 0.6 },
  /** Indicators that slide between options (tab bar, segmented control). */
  slide: { damping: 22, stiffness: 260, mass: 0.8 },
  /** Larger surfaces settling into place. */
  settle: { damping: 20, stiffness: 160, mass: 1 },
} as const;

export const durations = { fast: 160, base: 260, enter: 420, exit: 180 } as const;

/** Delay between siblings entering as a list, capped so long lists don't wait. */
export const STAGGER_MS = 45;
export const STAGGER_MAX = 8;
export const staggerDelay = (index: number) => Math.min(index, STAGGER_MAX) * STAGGER_MS;
