import type { Theme } from './themes';

/**
 * The room kept between a focused field and the keyboard: a line of refusal
 * copy, which a field draws under itself, and the usual gap below it.
 */
export const focusedFieldClearance = (theme: Theme, fontScale: number) =>
  theme.spacing.sm +
  theme.type.error.lineHeight *
    Math.min(fontScale, theme.maxFontScaleMultiplier) +
  theme.spacing.md;
