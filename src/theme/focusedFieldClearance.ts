import type { UnistylesMiniRuntime } from 'react-native-unistyles';
import { COMPACT_HEIGHT } from '#constants/layout';
import type { Theme } from './themes';

/**
 * The room kept between a focused field and the keyboard: a line of refusal
 * copy, which a field draws under itself, and the usual gap below it. On a
 * phone on its side that room would push the field itself out of sight.
 */
export const focusedFieldClearance = (
  theme: Theme,
  { fontScale, screen }: Pick<UnistylesMiniRuntime, 'fontScale' | 'screen'>,
) =>
  screen.height < COMPACT_HEIGHT
    ? theme.spacing.sm
    : theme.spacing.sm +
      theme.type.error.lineHeight *
        Math.min(fontScale, theme.maxFontScaleMultiplier) +
      theme.spacing.md;
