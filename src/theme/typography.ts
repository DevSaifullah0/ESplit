// Inter (OFL, bundled in src/assets/fonts). One PostScript name per weight so
// iOS and Android resolve the same face; never combine with fontWeight.
export const fonts = {
  regular: 'Inter-Regular',
  medium: 'Inter-Medium',
  semibold: 'Inter-SemiBold',
  bold: 'Inter-Bold',
} as const;

export const fontSize = { xs: 11, sm: 13, md: 15, lg: 17, xl: 20, '2xl': 24, '3xl': 30, display: 36 } as const;

/** Type roles. Sizes follow the OS text-size setting (allowFontScaling stays on). */
export const type = {
  display: { fontFamily: fonts.bold, fontSize: fontSize.display, lineHeight: 42, letterSpacing: -0.8 },
  largeTitle: { fontFamily: fonts.bold, fontSize: fontSize['3xl'], lineHeight: 36, letterSpacing: -0.6 },
  title: { fontFamily: fonts.semibold, fontSize: fontSize['2xl'], lineHeight: 30, letterSpacing: -0.4 },
  title2: { fontFamily: fonts.semibold, fontSize: fontSize.xl, lineHeight: 26, letterSpacing: -0.2 },
  headline: { fontFamily: fonts.semibold, fontSize: fontSize.lg, lineHeight: 22 },
  body: { fontFamily: fonts.regular, fontSize: fontSize.lg, lineHeight: 24 },
  callout: { fontFamily: fonts.regular, fontSize: fontSize.md, lineHeight: 20 },
  footnote: { fontFamily: fonts.regular, fontSize: fontSize.sm, lineHeight: 18 },
  caption: { fontFamily: fonts.medium, fontSize: fontSize.xs + 1, lineHeight: 16 },
  label: { fontFamily: fonts.semibold, fontSize: fontSize.sm, lineHeight: 18, letterSpacing: 0.1 },
};

/** Tabular figures for every amount. */
export const tabular = { fontVariant: ['tabular-nums' as const] };
