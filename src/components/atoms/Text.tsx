import React from 'react';
import {
  Text as RNText,
  type TextProps as RNTextProps,
  type TextStyle,
  type StyleProp,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { StyleSheet } from 'react-native-unistyles';
import { useFontScaleCeiling } from '#hooks/ui/useTextEnlarged';
import type { TypeRoleName } from '#theme/foundations/type';
import type { ThemeColors } from '#theme/themes';

export type TextRole = TypeRoleName;

export type TextTone =
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'onPrimary'
  | 'onPrimaryLight'
  | 'onSurfaceVariant'
  | 'error'
  | 'danger'
  | 'accent'
  | 'success'
  | 'warning'
  | 'info';

type ColorToken = {
  [K in keyof ThemeColors]: ThemeColors[K] extends string ? K : never;
}[keyof ThemeColors];

/** The token each tone paints; `toneContrast.test.ts` holds every one to AA. */
export const TONE_COLOR: Record<TextTone, ColorToken> = {
  primary: 'textPrimary',
  secondary: 'textSecondary',
  tertiary: 'textTertiary',
  onPrimary: 'onPrimary',
  onPrimaryLight: 'onPrimaryLight',
  onSurfaceVariant: 'textOnSurfaceVariant',
  error: 'error',
  danger: 'danger',
  accent: 'primaryText',
  success: 'success',
  warning: 'warning',
  info: 'info',
};

export type TextWeight = 'regular' | 'medium' | 'semibold' | 'bold';

export type TextAlign = 'left' | 'center' | 'right';

export type TextLineHeight = 'tight' | 'normal' | 'relaxed' | 'loose';

export type TextSize =
  | '2xs'
  | 'xs'
  | 'sm'
  | 'base'
  | 'md'
  | 'lg'
  | 'xl'
  | '2xl'
  | '3xl'
  | '4xl'
  | '5xl';

/**
 * `role` is the typography role, which shadows RN's ARIA-style `role`; nothing
 * in the tree passes that one, and `accessibilityRole` is the spelling the 78
 * accessible elements already use.
 */
export interface TextProps extends Omit<RNTextProps, 'style' | 'role'> {
  role?: TextRole;
  tone?: TextTone;
  align?: TextAlign;
  /** Kit-only escape hatch: a size no role provides. */
  size?: TextSize;
  /** Kit-only escape hatch: a weight no role provides. */
  weight?: TextWeight;
  /** Kit-only escape hatch: leading a role does not carry. */
  lineHeight?: TextLineHeight;
  style?: StyleProp<TextStyle>;
}

/** The cap on the phone's text size, for every text the app draws. */
const useCeiling = (): Pick<RNTextProps, 'maxFontSizeMultiplier'> => ({
  maxFontSizeMultiplier: useFontScaleCeiling(),
});

/** Reanimated's text under the same cap; its style is the caller's own. */
export const AnimatedText: React.FC<
  React.ComponentProps<typeof Animated.Text>
> = props => <Animated.Text {...props} {...useCeiling()} />;

export const Text: React.FC<TextProps> = ({
  role = 'body',
  tone,
  align,
  size,
  weight,
  lineHeight,
  style,
  children,
  ...rest
}) => {
  const ceiling = useCeiling();
  const variantStyles = styles.useVariants({
    role,
    tone,
    align,
    size,
    weight,
    lineHeight,
  });
  return (
    <RNText
      // An error is read as it appears, on Android; iOS hears a form's first
      // error from its submit (`reportValidationErrors`).
      accessibilityLiveRegion={role === 'error' ? 'polite' : undefined}
      {...rest}
      {...ceiling}
      style={[variantStyles.text, style]}
    >
      {children}
    </RNText>
  );
};

const styles = StyleSheet.create(theme => ({
  text: {
    color: theme.colors.textPrimary,
    variants: {
      // A role carries size, weight, leading and tracking together — and only
      // those: colour is `tone`'s job, so `role="error"` pairs with
      // `tone="error"`. Declared first, so a kit escape hatch below can still
      // override one of its properties.
      role: {
        display: theme.type.display,
        title: theme.type.title,
        subheading: theme.type.subheading,
        heading: theme.type.heading,
        body: theme.type.body,
        bodyStrong: theme.type.bodyStrong,
        caption: theme.type.caption,
        label: theme.type.label,
        footnote: theme.type.footnote,
        footnoteStrong: theme.type.footnoteStrong,
        error: theme.type.error,
      },
      tone: {
        primary: { color: theme.colors[TONE_COLOR.primary] },
        secondary: { color: theme.colors[TONE_COLOR.secondary] },
        tertiary: { color: theme.colors[TONE_COLOR.tertiary] },
        onPrimary: { color: theme.colors[TONE_COLOR.onPrimary] },
        onPrimaryLight: { color: theme.colors[TONE_COLOR.onPrimaryLight] },
        onSurfaceVariant: { color: theme.colors[TONE_COLOR.onSurfaceVariant] },
        error: { color: theme.colors[TONE_COLOR.error] },
        danger: { color: theme.colors[TONE_COLOR.danger] },
        accent: { color: theme.colors[TONE_COLOR.accent] },
        success: { color: theme.colors[TONE_COLOR.success] },
        warning: { color: theme.colors[TONE_COLOR.warning] },
        info: { color: theme.colors[TONE_COLOR.info] },
      },
      align: {
        left: { textAlign: 'left' },
        center: { textAlign: 'center' },
        right: { textAlign: 'right' },
      },
      // `size` sets only `fontSize`, so it keeps the role's leading and would
      // clip glyphs at `2xl` and up — hence the per-size leading there.
      size: {
        '2xs': { fontSize: theme.fonts.size['2xs'] },
        xs: { fontSize: theme.fonts.size.xs },
        sm: { fontSize: theme.fonts.size.sm },
        base: { fontSize: theme.fonts.size.base },
        md: { fontSize: theme.fonts.size.md },
        lg: { fontSize: theme.fonts.size.lg },
        xl: { fontSize: theme.fonts.size.xl },
        '2xl': {
          fontSize: theme.fonts.size['2xl'],
          lineHeight: theme.fonts.size['2xl'] * 1.25,
        },
        '3xl': {
          fontSize: theme.fonts.size['3xl'],
          lineHeight: theme.fonts.size['3xl'] * 1.2,
        },
        '4xl': {
          fontSize: theme.fonts.size['4xl'],
          lineHeight: theme.fonts.size['4xl'] * 1.2,
        },
        '5xl': {
          fontSize: theme.fonts.size['5xl'],
          lineHeight: theme.fonts.size['5xl'] * 1.2,
        },
      },
      weight: {
        regular: { fontWeight: theme.fonts.weight.regular },
        medium: { fontWeight: theme.fonts.weight.medium },
        semibold: { fontWeight: theme.fonts.weight.semibold },
        bold: { fontWeight: theme.fonts.weight.bold },
      },
      lineHeight: {
        tight: { lineHeight: theme.typography.lineHeight.tight },
        normal: { lineHeight: theme.typography.lineHeight.normal },
        relaxed: { lineHeight: theme.typography.lineHeight.relaxed },
        loose: { lineHeight: theme.typography.lineHeight.loose },
      },
    },
  },
}));
