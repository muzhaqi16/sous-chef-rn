import React from 'react';

import { Avatar } from '#components/atoms/Avatar';
import { kitTestIDs } from '#components/testIDs';
import { ThemedActivityIndicator } from '#components/atoms/themedComponents';
import {
  Icon,
  TONE_TO_COLOR,
  type IconName,
  type IconLibrary,
  type IconSizeName,
  type IconTone,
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
  /** A person in place of the glyph, such as the user: their photo, or an avatar without one. */
  person?: { photoUri: string | null | undefined };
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

const VARIANT_TONE: Record<ActionVariant, IconTone> = {
  default: 'textPrimary',
  primary: 'primary',
  secondary: 'textSecondary',
  success: 'success',
  error: 'error',
  warning: 'warning',
};

interface HeaderActionIconProps {
  action: HeaderAction;
  /** Icon size when the action doesn't specify one. */
  defaultSize?: IconSizeName;
}

/**
 * Shared appearance rules: disabled renders tertiary, `color` beats `tone` beats
 * `variant`, the spinner takes the same resolved color.
 */
export const HeaderActionIcon: React.FC<HeaderActionIconProps> = ({
  action,
  defaultSize = 'md',
}) => {
  const tone = action.tone ?? VARIANT_TONE[action.variant ?? 'default'];

  if (action.loading) {
    return (
      <ThemedActivityIndicator
        size="small"
        uniProps={t => ({ color: action.color ?? TONE_TO_COLOR[tone](t) })}
      />
    );
  }

  if (action.person) {
    return (
      <Avatar
        uri={action.person.photoUri}
        size={sizes.icon[action.size ?? defaultSize]}
        testID={
          action.testID ? kitTestIDs.actionPhoto(action.testID) : undefined
        }
      />
    );
  }

  const dimmed = !!action.disabled || !!action.disabledReason;

  return (
    <Icon
      name={action.icon}
      size={action.size ?? defaultSize}
      library={action.library}
      tone={dimmed ? 'textTertiary' : tone}
      color={dimmed ? undefined : action.color}
    />
  );
};
