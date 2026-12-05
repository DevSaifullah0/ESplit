// ESplit "Midnight Emerald" palette and semantic tokens. Components read
// tokens through useTheme(); nothing outside this file hard-codes a colour.

export const brand = {
  midnight: '#071C17',
  deepEmerald: '#103D32',
  emerald: '#1E8E65',
  mint: '#35C98A',
  champagne: '#C5A46D',
  softWhite: '#F5F7F4',
} as const;

export type Colors = {
  background: string;
  /** Screen backdrop gradient, top to bottom. Light: cream into mint; dark: solid. */
  backdropTop: string;
  backdropBottom: string;
  surface: string;
  surfaceElevated: string;
  /** Pressed rows, segmented-control track, skeletons. */
  surfaceMuted: string;
  primary: string;
  /** Filled primary buttons (AA contrast with onPrimary in both themes). */
  primaryFill: string;
  primaryPressed: string;
  onPrimary: string;
  secondary: string;
  accent: string;
  /** Text-coloured actions: links, header buttons, plain buttons. */
  link: string;
  textPrimary: string;
  textSecondary: string;
  border: string;
  success: string;
  danger: string;
  warning: string;
  glassBackground: string;
  glassBorder: string;
  overlay: string;
  /** Balance-rail track. */
  rail: string;
  /** Inverse banner (offline). */
  inverseSurface: string;
  onInverse: string;
  shadow: string;
  /** Hero cards: deep emerald gradient in both themes. */
  heroFrom: string;
  heroTo: string;
  onHero: string;
  onHeroSecondary: string;
  heroOwed: string;
  heroOwe: string;
  heroAccent: string;
  chart: readonly string[];
};

export const light: Colors = {
  // Matches the backdrop's top so headers and sheets meet it seamlessly.
  background: '#FCF7EA',
  backdropTop: '#FCF7EA',
  backdropBottom: '#EDF7F0',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#EAF0EC',
  primary: '#103D32',
  primaryFill: '#103D32',
  primaryPressed: '#0B3027',
  onPrimary: '#FFFFFF',
  secondary: '#1E8E65',
  accent: '#A98243',
  link: '#103D32',
  textPrimary: '#17251F',
  // Spec #718078 measured 3.85:1 on background; darkened to clear WCAG AA.
  // Darkened again to keep 4.5:1 on the mint end of the backdrop.
  textSecondary: '#5E6B64',
  border: '#E2EAE4',
  success: '#16865B',
  danger: '#C94343',
  // Spec #A66A13 measured 4.48:1; darkened to clear AA.
  warning: '#94600F',
  glassBackground: '#FFFFFFCC',
  glassBorder: '#FFFFFFB3',
  overlay: '#071C1766',
  rail: '#D3DDD6',
  inverseSurface: '#103D32',
  onInverse: '#F5F7F4',
  shadow: '#0B2A22',
  heroFrom: '#164A3C',
  heroTo: '#071C17',
  onHero: '#F5F7F4',
  onHeroSecondary: '#A5B5AC',
  heroOwed: '#35C98A',
  heroOwe: '#FF8A80',
  heroAccent: '#C5A46D',
  chart: ['#1E8E65', '#35C98A', '#103D32', '#C5A46D', '#83A98C'],
};

export const dark: Colors = {
  background: '#071C17',
  backdropTop: '#071C17',
  backdropBottom: '#071C17',
  surface: '#103029',
  surfaceElevated: '#164237',
  surfaceMuted: '#1A4639',
  primary: '#1E8E65',
  // #1E8E65 gives white text 4.1:1; the spec's pressed emerald gives 5.6:1.
  primaryFill: '#187653',
  primaryPressed: '#146246',
  onPrimary: '#FFFFFF',
  secondary: '#35C98A',
  accent: '#C5A46D',
  link: '#35C98A',
  textPrimary: '#F5F7F4',
  textSecondary: '#A5B5AC',
  border: '#285044',
  success: '#35C98A',
  danger: '#FF7373',
  warning: '#F0BC64',
  glassBackground: '#103D32B8',
  glassBorder: '#FFFFFF24',
  overlay: '#00000099',
  rail: '#2E5A4D',
  inverseSurface: '#F5F7F4',
  onInverse: '#071C17',
  shadow: '#000000',
  heroFrom: '#1A5443',
  heroTo: '#0B2A22',
  onHero: '#F5F7F4',
  onHeroSecondary: '#A5B5AC',
  heroOwed: '#35C98A',
  heroOwe: '#FF8A80',
  heroAccent: '#C5A46D',
  chart: ['#35C98A', '#1E8E65', '#83A98C', '#C5A46D', '#A5B5AC'],
};

/** Member avatar colours (fill, initial), drawn from the brand palette. */
export const AVATARS: readonly { bg: string; fg: string }[] = [
  { bg: '#1E8E65', fg: '#FFFFFF' },
  { bg: '#103D32', fg: '#F5F7F4' },
  { bg: '#35C98A', fg: '#071C17' },
  { bg: '#C5A46D', fg: '#071C17' },
  { bg: '#83A98C', fg: '#071C17' },
  { bg: '#2F6B57', fg: '#FFFFFF' },
  { bg: '#A98243', fg: '#FFFFFF' },
  { bg: '#5B8F7B', fg: '#FFFFFF' },
];
export const AVATAR_DEPARTED = { bg: '#9AA6A0', fg: '#FFFFFF' };

export function avatarFor(userId: string): { bg: string; fg: string } {
  let h = 0;
  for (let i = 0; i < userId.length; i++) {
    h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return AVATARS[h % AVATARS.length];
}
