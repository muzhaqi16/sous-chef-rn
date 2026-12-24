import React from 'react';
import { StyleSheet } from 'react-native-unistyles';

import { CachedImage } from '#components/atoms/CachedImage';
import { kitTestIDs } from '#components/testIDs';
import {
  ThemedActivityIndicator,
  ThemedIcon,
} from '#components/atoms/themedComponents';
import type {
  IconName,
  IconLibrary,
  IconSizeName,
  IconTone,
} from '#components/atoms/Icon';
import { sizes } from '#theme/foundations/sizes';
import type { MenuItem } from '#components/molecules/ActionMenu';

export type ActionVariant =
  | 'default'
  | 'primary'
  | 'secondary'
  | 'success'
  | 'error'
  | 'warning';

/** What a tap on a bar action does: run it, or open its menu. */
type ActionPress =
  | { onPress: () => void; menu?: undefined }
  | { menu: readonly MenuItem[]; onPress?: undefined };

/**
 * One action in a screen-level action bar, shared by every bar renderer
 * (`Header`, `CollapsingHeroDetail`) so color precedence and loading/disabled
 * treatment cannot drift between them.
 */
export type HeaderAction = HeaderActionLook & ActionPress;

interface HeaderActionLook {
  icon: IconName;
  variant?: ActionVariant;
  /** Beats `tone` and `variant`. */
  color?: string;
  /** Beats `variant`. */
  tone?: IconTone;
  disabled?: boolean;
  /** Why it can't run: it dims, is read with the name, and a tap says it. */
  disabledReason?: string;
  loading?: boolean;
  /**
   * REQUIRED, like `SwipeAction.label`: a header action is an icon with no
   * text, so nothing else can name it and a screen reader announces a bare
   * "button". Optional here is how four of them shipped unnamed.
   */
  accessibilityLabel: string;
  /** A photo in place of the glyph, such as the user's own; the glyph shows without one. */
  photoUri?: string | null;
  /** Header bars only. */
  badge?: number;
  /** A state glyph on the button's corner, such as a photo pending review. */
  mark?: IconName;
  size?: IconSizeName;
  library?: IconLibrary;
  testID?: string;
  /** Layout measurement for positioning spotlight tutorials. */
  onMeasure?: (rect: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => void;
}

type ActionColorTheme = {
  colors: {
    textPrimary: string;
    textSecondary: string;
    primary: string;
    success: string;
    error: string;
    warning: string;
  };
};

function resolveVariantColor(
  variant: ActionVariant = 'default',
  t: ActionColorTheme,
): string {
  switch (variant) {
    case 'primary':
      return t.colors.primary;
    case 'secondary':
      return t.colors.textSecondary;
    case 'success':
      return t.colors.success;
    case 'error':
      return t.colors.error;
    case 'warning':
      return t.colors.warning;
    case 'default':
    default:
      return t.colors.textPrimary;
  }
}

interface HeaderActionIconProps {
  action: HeaderAction;
  /** Icon size when the action doesn't specify one. */
  defaultSize?: IconSizeName;
}

/**
 * Shared appearance rules: disabled renders tertiary, `color` beats `tone` beats
 * `variant`, the spinner takes the same resolved color. Colors resolve through
 * withUnistyles so a theme change doesn't re-render the parent bar.
 */
export const HeaderActionIcon: React.FC<HeaderActionIconProps> = ({
  action,
  defaultSize = 'md',
}) => {
  if (action.loading) {
    return (
      <ThemedActivityIndicator
        size="small"
        uniProps={t => ({
          color: action.color ?? resolveVariantColor(action.variant, t),
        })}
      />
    );
  }

  if (action.photoUri) {
    const size = action.size ?? defaultSize;
    return (
      <CachedImage
        uri={action.photoUri}
        style={styles.photo(size)}
        displaySize={sizes.icon[size]}
        accessible={false}
        {...(action.testID
          ? { testID: kitTestIDs.actionPhoto(action.testID) }
          : {})}
      />
    );
  }

  const dimmed = !!action.disabled || !!action.disabledReason;
  const tone = dimmed ? 'textTertiary' : action.color ? undefined : action.tone;

  return (
    <ThemedIcon
      name={action.icon}
      size={action.size ?? defaultSize}
      library={action.library}
      tone={tone}
      uniProps={t => ({
        color:
          dimmed || tone
            ? undefined
            : action.color ?? resolveVariantColor(action.variant, t),
      })}
    />
  );
};

const styles = StyleSheet.create(theme => ({
  photo: (size: IconSizeName) => ({
    width: theme.sizes.icon[size],
    height: theme.sizes.icon[size],
    borderRadius: theme.sizes.icon[size] / 2,
  }),
}));
