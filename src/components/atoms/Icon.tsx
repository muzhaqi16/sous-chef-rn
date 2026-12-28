import React from 'react';
import type { AccessibilityProps } from 'react-native';
import { sizes } from '#theme/foundations/sizes';
import { Ionicons } from '@react-native-vector-icons/ionicons';
import { withUnistyles } from 'react-native-unistyles';
import type { Theme } from '#theme/themes';
import SortGlyph from '#assets/icons/svg/glyphs/sort.svg';

type IoniconsIconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * The app's own glyphs, drawn by name beside Ionicons' set. Each fills with
 * `currentColor`, so `color` paints it as it paints a font glyph. Sources and
 * licences: `src/assets/icons/svg/glyphs/NOTICE.md`.
 */
const GLYPHS = {
  sort: withUnistyles(SortGlyph),
};

type GlyphName = keyof typeof GLYPHS;

const isGlyph = (name: string): name is GlyphName =>
  Object.hasOwn(GLYPHS, name);

export type IconName = IoniconsIconName | GlyphName;

// Kept for backward compatibility — all icons now use Ionicons
export type IconLibrary = string;

// withUnistyles wraps the third-party Ionicons component so its `color` prop
// can react to theme changes: Unistyles binds a node's `style`, never another
// prop. uniProps is re-evaluated on every theme change and only this Icon
// re-renders, not the parent screen.
const ThemedIonicons = withUnistyles(Ionicons);

// An icon is never the label: its glyph is a private-use character, which a
// parent's derived label otherwise joins in ("<glyph>, At Giant-Eagle").
const DECORATIVE: AccessibilityProps = {
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
};

export const TONE_TO_COLOR = {
  // A glyph is a foreground: the brand fill `primary` reads 2.35:1 on a light page.
  primary: (t: Theme) => t.colors.primaryText,
  onPrimaryLight: (t: Theme) => t.colors.onPrimaryLight,
  secondary: (t: Theme) => t.colors.secondary,
  border: (t: Theme) => t.colors.border,
  textPrimary: (t: Theme) => t.colors.textPrimary,
  textSecondary: (t: Theme) => t.colors.textSecondary,
  textTertiary: (t: Theme) => t.colors.textTertiary,
  textInverse: (t: Theme) => t.colors.textInverse,
  textOnSurfaceVariant: (t: Theme) => t.colors.textOnSurfaceVariant,
  error: (t: Theme) => t.colors.error,
  warning: (t: Theme) => t.colors.warning,
  expiring: (t: Theme) => t.colors.expiration.warningText,
  expired: (t: Theme) => t.colors.expiration.expiredText,
  success: (t: Theme) => t.colors.success,
  info: (t: Theme) => t.colors.info,
  danger: (t: Theme) => t.colors.danger,
  iconPrimary: (t: Theme) => t.colors.iconPrimary,
  iconOnPrimary: (t: Theme) => t.colors.iconOnPrimary,
  iconDisabled: (t: Theme) => t.colors.iconDisabled,
  iconSecondary: (t: Theme) => t.colors.iconSecondary,
  iconTertiary: (t: Theme) => t.colors.iconTertiary,
  onPrimary: (t: Theme) => t.colors.onPrimary,
  onError: (t: Theme) => t.colors.onError,
  onSuccess: (t: Theme) => t.colors.onSuccess,
  onScrim: (t: Theme) => t.colors.onScrim,
  onWarning: (t: Theme) => t.colors.onWarning,
  onNavigation: (t: Theme) => t.colors.onNavigation,
  background: (t: Theme) => t.colors.background,
  favorite: (t: Theme) => t.colors.favorite,
  rating: (t: Theme) => t.colors.rating,
  // Nested paths need an entry here; a caller cannot express one as a key.
  alertBannerError: (t: Theme) => t.colors.alertBanner.error.text,
  alertBannerWarning: (t: Theme) => t.colors.alertBanner.warning.text,
  alertBannerInfo: (t: Theme) => t.colors.alertBanner.info.text,
  alertBannerSuccess: (t: Theme) => t.colors.alertBanner.success.text,
};

export type IconTone = keyof typeof TONE_TO_COLOR;

/** A named step of `theme.sizes.icon`, resolved here so a call site need not. */
export type IconSizeName = keyof typeof sizes.icon;

const ICON_STEPS = Object.keys(sizes.icon) as IconSizeName[];

/** The ramp step nearest `px`, for an icon drawn in proportion to its box. */
export const iconStepNear = (px: number): IconSizeName =>
  ICON_STEPS.reduce((best, step) =>
    Math.abs(sizes.icon[step] - px) < Math.abs(sizes.icon[best] - px)
      ? step
      : best,
  );

interface IconProps {
  name: string;
  /** A step of the icon ramp, which scales with display density. */
  size?: IconSizeName;
  /** Static color (hex / rgba). Use `tone` for theme-derived colors. */
  color?: string;
  /** Theme-derived color that reactively updates when the user changes the
   * brand color or theme. Mutually exclusive with `color` — `tone` wins. */
  tone?: IconTone;
  library?: IconLibrary;
  testID?: string;
}

export const Icon: React.FC<IconProps> = ({
  name,
  size = 'md',
  color,
  tone,
  testID,
}) => {
  // A step resolves from the THEME, not the foundation module, so density
  // scales it; resolving it here would freeze it as a literal does.
  // `uniProps` wins over the prop, so the prop carries the fallback.
  const px = sizes.icon[size];
  const sizeProps = (t: Theme) => ({ size: t.sizes.icon[size] });
  if (isGlyph(name)) {
    const Glyph = GLYPHS[name];
    const side = (t: Theme) => t.sizes.icon[size];
    return (
      <Glyph
        {...DECORATIVE}
        testID={testID}
        width={px}
        height={px}
        uniProps={t => ({
          color:
            color ?? (tone ? TONE_TO_COLOR[tone](t) : t.colors.textPrimary),
          width: side(t),
          height: side(t),
        })}
      />
    );
  }
  // `color` is an explicit override and wins over `tone`. This supports the
  // pattern `<Icon color={maybeOverride} tone="textSecondary" />` where the
  // tone is the theme-reactive fallback when the override is undefined.
  if (color != null) {
    return (
      <ThemedIonicons
        {...DECORATIVE}
        testID={testID}
        name={name as IoniconsIconName}
        size={px}
        color={color}
        uniProps={t => sizeProps(t)}
      />
    );
  }
  if (tone) {
    const resolveColor = TONE_TO_COLOR[tone];
    return (
      <ThemedIonicons
        {...DECORATIVE}
        testID={testID}
        name={name as IoniconsIconName}
        size={px}
        uniProps={t => ({
          color: resolveColor(t),
          ...sizeProps(t),
        })}
      />
    );
  }
  // No explicit `color` or `tone`: the theme's primary text color, so icons
  // stay visible in dark mode. Never a hardcoded #000.
  return (
    <ThemedIonicons
      {...DECORATIVE}
      testID={testID}
      name={name as IoniconsIconName}
      size={px}
      uniProps={t => ({
        color: t.colors.textPrimary,
        ...sizeProps(t),
      })}
    />
  );
};
