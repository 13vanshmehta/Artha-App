import { useMemo } from 'react';
import { useTheme } from '../context/ThemeContext';
import { oledDarkColors, Palette, sunsetNavyColors } from './colors';
import { getSurfaces } from './surfaces';

/** The app palette with its surface, text and accent roles moved to the wallet look. */
const toWalletPalette = (base: Palette, isDark: boolean): Palette => {
  const s = getSurfaces(isDark);
  return {
    ...base,
    background: s.page,
    backgroundSecondary: s.control,
    surface: s.card,
    surfaceElevated: s.panel,
    surfacePressed: s.control,
    surfacePaleBlue: s.control,
    bluePale: s.control,
    card: s.card,
    cardBorder: s.cardBorder,
    border: s.hairline,
    borderHairline: s.hairline,
    midnightCard: isDark ? s.card : base.midnightCard,
    midnightSubtle: isDark ? s.panel : base.midnightSubtle,
    navyDeep: isDark ? base.navyDeep : s.ink,
    navyPrimary: s.ink,
    textPrimary: s.ink,
    textSecondary: s.muted,
    textMuted: s.muted,
    accent: s.solid,
    onAccent: s.onSolid,
    borderFocus: s.ink,
    positive: s.green,
  };
};

const walletLight = toWalletPalette(sunsetNavyColors, false);
const walletDark = toWalletPalette(oledDarkColors, true);

/** Same shape as useTheme, for screens that use the wallet look. */
export function useWalletTheme() {
  const theme = useTheme();
  return useMemo(
    () => ({ ...theme, colors: theme.isDark ? walletDark : walletLight }),
    [theme],
  );
}
