import { borderWidth } from './foundations/borderWidth';
import { radii } from './foundations/radii';
import { darkShadows, shadows } from './foundations/shadows';
import { sizes } from './foundations/sizes';
import { layout, spacing } from './foundations/spacing';
import { darkColors, lightColors } from './foundations/themeColors';
import { MAX_FONT_SCALE, type } from './foundations/type';
import { fonts, typography } from './foundations/typography';
import { zIndex } from './foundations/zIndex';
import { motion } from './motion';
import { TOUCH_TARGET_MIN } from './touchTarget';

const commonTheme = {
  spacing,
  layout,
  motion,
  type,
  maxFontScaleMultiplier: MAX_FONT_SCALE,
  typography,
  fonts,
  radii,
  borderWidth,
  sizes: {
    ...sizes,
    touchTarget: { ...sizes.touchTarget, min: TOUCH_TARGET_MIN },
  },
  zIndex,
  opacity: {
    pressed: 0.7,
    disabled: 0.5,
    cardPressed: 0.95,
  },
};

export const lightTheme = {
  ...commonTheme,
  shadows,
  colors: lightColors,
};

export const darkTheme = {
  ...commonTheme,
  shadows: darkShadows,
  colors: darkColors,
};

// Type exports
export type Theme = typeof lightTheme;
export type AnyTheme = typeof lightTheme | typeof darkTheme;
export type ThemeColors = Theme['colors'];
