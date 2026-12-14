import {
  colors,
  darkExpiration,
  chartCategorical,
  darkChartCategorical,
} from './foundations/colors';
import { brand } from './foundations/brand';

import { onColor } from './foundations/derivePalette';

/**
 * The brand's foreground, fixed rather than derived: white on the brand orange
 * is 2.58:1, below AA by decision (`onColor.test.ts`). A user-picked brand
 * derives its own in `applyAppearance`, where the swatches span light and dark.
 */
const onBrand = colors.neutral[0];
import { spacing, layout } from './foundations/spacing';
import { typography, fonts } from './foundations/typography';
import { radii } from './foundations/radii';
import { borderWidth } from './foundations/borderWidth';
import { shadows, darkShadows } from './foundations/shadows';
import { sizes } from './foundations/sizes';
import { zIndex } from './foundations/zIndex';
import { motion } from './motion';
import { TOUCH_TARGET_MIN } from './touchTarget';
import { type, MAX_FONT_SCALE } from './foundations/type';

/**
 * The status hues as TEXT, so each clears AA body contrast on every page ground
 * of its theme (`toneContrast.test.ts`). The foundation 600s do not: light
 * green and amber sit near 3:1, dark red and blue under 3:1 on `surface`.
 */
const lightSemantic = {
  error: colors.validation.errorText,
  success: '#007D28',
  warning: '#AD5400',
  info: colors.info,
};

const darkSemantic = {
  error: '#FF6F68',
  success: '#81C784',
  warning: '#FFB74D',
  info: '#64B5F6',
};

// Solid, like the light pastels they mirror: a translucent tint over `surface`
// takes red and blue copy under AA.
const darkValidation: typeof colors.validation = {
  error: darkSemantic.error,
  errorText: '#EF9A9A',
  errorBg: '#3D2A2A',
  success: darkSemantic.success,
  successBg: '#2A3D2A',
  warning: darkSemantic.warning,
  warningBg: '#3D3225',
  info: darkSemantic.info,
  infoBg: '#2A303D',
};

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
  colors: {
    ...colors,
    // Primary — the logo orange (`appConfig.branding.primaryColor`, jaffa by
    // default), as a fill and as brand text. Both sit below AA by decision:
    // 2.58:1 under white, 2.35:1 as text on the page (`toneContrast.test.ts`).
    primary: brand[500],
    primaryLight: brand[100],
    primaryDark: brand[700],
    primaryText: brand[500],
    onPrimaryLight: brand[500],
    onPrimary: onBrand,
    onError: onColor(
      lightSemantic.error,
      colors.neutral[0],
      colors.neutral[900],
    ),
    onSuccess: onColor(
      lightSemantic.success,
      colors.neutral[0],
      colors.neutral[900],
    ),
    onWarning: onColor(
      lightSemantic.warning,
      colors.neutral[0],
      colors.neutral[900],
    ),
    onInfo: onColor(lightSemantic.info, colors.neutral[0], colors.neutral[900]),
    // Over a photo, a camera preview or a dark scrim — a ground the theme
    // does not paint, so this stays light in both appearances.
    onScrim: colors.neutral[0],

    // Secondary
    secondary: colors.charade[400],
    secondaryLight: colors.charade[100],
    onSecondary: colors.neutral[900],

    // Background — warm off-white app surface with white cards layered above it,
    // so cards read as elevated from the background tone itself, not shadow
    // alone. Sits a half-step below neutral[50] (#F6F4F0) so white cards
    // separate clearly without the bg reading as gray.
    background: '#F6F4F0',
    backgroundSecondary: colors.neutral[100],
    surface: colors.neutral[0],
    surfaceVariant: colors.neutral[100],

    // Text — three distinct, all WCAG-AA tones on the warm-white background.
    textPrimary: colors.neutral[900], // ~14:1
    textSecondary: colors.neutral[700], // ~7.5:1
    textTertiary: colors.neutral[600], // ~5.4:1 — distinct from secondary
    textInverse: colors.neutral[0],
    textOnSurfaceVariant: colors.neutral[700],

    // Input specific
    inputBackground: colors.neutral[0],
    inputText: colors.neutral[900],
    // Between `neutral[500]` (3.98:1 on white) and `textTertiary`, so a hint stays
    // lighter than copy and still reads at AA on the input.
    inputPlaceholder: '#736D62',

    // Borders
    border: colors.neutral[300],
    borderLight: colors.neutral[200],
    divider: colors.neutral[200],
    // The edge that alone shows a control is there: an empty input, an
    // unchecked box, a switch's off track. 3:1 on what it sits on (WCAG 1.4.11).
    controlBorder: colors.neutral[500],
    switchThumb: colors.neutral[0],

    // Semantic
    success: lightSemantic.success,
    successLight: colors.validation.successBg,
    warning: lightSemantic.warning,
    warningLight: colors.validation.warningBg,
    error: lightSemantic.error,
    errorLight: colors.validation.errorBg,
    info: lightSemantic.info,
    infoLight: colors.validation.infoBg,
    danger: lightSemantic.error,

    // Components specific
    black: colors.neutral[1000],
    transparent: colors.transparent,
    chipText: colors.neutral[700],

    // Icon colors - semantic tokens for consistent icon styling
    iconPrimary: brand[500],
    iconSecondary: colors.neutral[600],
    iconTertiary: colors.neutral[500],
    iconDisabled: colors.neutral[400],
    iconOnPrimary: onBrand,
    iconOnSurface: colors.neutral[900],

    // Status colors - for invites, tasks, etc.
    status: colors.status,

    // Role colors - for user roles
    roles: colors.roles,

    // Validation colors - for forms
    validation: colors.validation,

    // Pantry redesign colors
    expiration: colors.expiration,
    chartCategorical,
    alertBanner: colors.alertBanner,

    // Overlay
    overlay: colors.overlay,
    // A wash over a card while it works, in the card's own tone.
    veil: 'rgba(255, 255, 255, 0.8)',

    // Action colors for swipe actions
    consumeAction: colors.actions.consume.light,
    wasteAction: colors.actions.waste.light,
    restockAction: colors.actions.restock.light,
    purchaseAction: colors.actions.purchase.light,
    unpurchaseAction: colors.actions.unpurchase.light,

    // Semantic action colors
    favorite: colors.actions.favorite.light,
    rating: colors.actions.rating.light,

    navigationSurface: colors.neutral[0],
    glassTint: 'transparent',
    onNavigation: colors.neutral[600],
  },
};

export const darkTheme = {
  ...commonTheme,
  shadows: darkShadows,
  colors: {
    ...colors,
    // Primary — the same fill as light mode.
    // primaryLight uses brand[400] @ 20% for a slightly brighter accent surface
    // since the deeper hue can swallow itself on dark backgrounds.
    primary: brand[500],
    primaryLight: brand[400] + '20',
    primaryDark: brand[600],
    primaryText: brand[500],
    onPrimaryLight: brand[300],
    onPrimary: onBrand,
    onError: onColor(
      darkSemantic.error,
      colors.neutral[0],
      colors.neutral[900],
    ),
    onSuccess: onColor(
      darkSemantic.success,
      colors.neutral[0],
      colors.neutral[900],
    ),
    onWarning: onColor(
      darkSemantic.warning,
      colors.neutral[0],
      colors.neutral[900],
    ),
    onInfo: onColor(darkSemantic.info, colors.neutral[0], colors.neutral[900]),
    // Over a photo, a camera preview or a dark scrim — a ground the theme
    // does not paint, so this stays light in both appearances.
    onScrim: colors.neutral[0],

    // Secondary
    secondary: colors.charade[400],
    secondaryLight: colors.charade[200],
    onSecondary: colors.neutral[0],

    // Background — warm charcoal app surface; surface/surfaceVariant step up
    // in lightness so layered cards read as elevated in dark mode too.
    background: colors.neutral[900],
    backgroundSecondary: colors.neutral[800],
    surface: colors.neutral[800],
    surfaceVariant: colors.neutral[700],

    // Text — three distinct tones on the warm-charcoal background.
    textPrimary: colors.neutral[50],
    textSecondary: colors.neutral[300],
    textTertiary: colors.neutral[400], // distinct, still high-contrast on dark
    textInverse: colors.neutral[900],
    textOnSurfaceVariant: colors.neutral[200],

    // Input specific
    inputBackground: colors.neutral[800],
    inputText: colors.neutral[50],
    // Between `neutral[400]` (4.16:1 on `surfaceVariant`) and `textSecondary`,
    // so a hint on the lightest dark ground stays at AA and still reads as one.
    inputPlaceholder: '#C8C3B9',

    // Borders
    border: colors.neutral[600],
    borderLight: colors.neutral[700],
    divider: colors.neutral[700],
    controlBorder: colors.neutral[500],
    // Light on dark: `surface` here is the row's own colour.
    switchThumb: colors.neutral[100],

    // Semantic
    success: darkSemantic.success,
    successLight: darkValidation.successBg,
    warning: darkSemantic.warning,
    warningLight: darkValidation.warningBg,
    error: darkSemantic.error,
    errorLight: darkValidation.errorBg,
    info: darkSemantic.info,
    infoLight: darkValidation.infoBg,
    danger: darkSemantic.error,

    // Components specific
    black: colors.neutral[1000],
    transparent: colors.transparent,
    chipText: colors.neutral[200],

    // Icon colors - semantic tokens for consistent icon styling
    iconPrimary: brand[400],
    iconSecondary: colors.neutral[300],
    iconTertiary: colors.neutral[400],
    iconDisabled: colors.neutral[500],
    iconOnPrimary: onBrand,
    iconOnSurface: colors.neutral[50],

    // Status colors — dark-adapted for visibility on dark surfaces
    status: {
      pending: darkSemantic.warning,
      accepted: darkSemantic.success,
      declined: darkSemantic.error,
      expired: '#9E9E9E',
      active: darkSemantic.info,
      inactive: '#757575',
    },

    // Role colors — brighter for dark backgrounds
    roles: {
      owner: '#FF8A65',
      admin: '#81C784',
      member: '#64B5F6',
      guest: '#BDBDBD',
    },

    // Validation colors — solid dark backgrounds (no light-mode pastels)
    validation: darkValidation,

    // Pantry redesign colors — dark-mode override values (same key shape as light).
    // Solid backgrounds prevent swipeable container background bleed-through.
    expiration: darkExpiration,
    chartCategorical: darkChartCategorical,
    // Alert banner — solid dark backgrounds instead of light-mode pastels
    alertBanner: {
      error: {
        bg: '#3D2A2A',
        border: '#5C3A3A',
        text: '#EF9A9A',
        iconBg: '#4A3030',
      },
      warning: {
        bg: '#3D3225',
        border: '#5C4A35',
        text: '#FDBA74',
        iconBg: '#4A3D2A',
      },
      info: {
        bg: colors.charade[950],
        border: colors.charade[900],
        text: colors.charade[300],
        iconBg: colors.charade[900],
      },
      success: {
        bg: '#2A3D2A',
        border: '#3A5C3A',
        text: '#A5D6A7',
        iconBg: '#304A30',
      },
    },

    // Overlay
    overlay: colors.overlay,
    veil: 'rgba(28, 27, 32, 0.8)',

    // Action colors for swipe actions (slightly adjusted for dark mode visibility)
    consumeAction: colors.actions.consume.dark,
    wasteAction: colors.actions.waste.dark,
    restockAction: colors.actions.restock.dark,
    purchaseAction: colors.actions.purchase.dark,
    unpurchaseAction: colors.actions.unpurchase.dark,

    // Semantic action colors
    favorite: colors.actions.favorite.dark,
    rating: colors.actions.rating.dark,

    navigationSurface: colors.charade[950],
    // Untinted glass is illegible over photos; a near-opaque wash hides the
    // material. 70% sits between.
    glassTint: `${colors.charade[950]}B3`,
    onNavigation: colors.neutral[0],
  },
};

// Type exports
export type Theme = typeof lightTheme;
export type AnyTheme = typeof lightTheme | typeof darkTheme;
export type ThemeColors = Theme['colors'];
