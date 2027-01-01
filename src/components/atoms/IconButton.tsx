import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import type { IconLibrary, IconSizeName } from '#components/atoms/Icon';
import { Icon, type IconTone } from '#components/atoms/Icon';
import { HapticService } from '#services/haptic/HapticService';
import { GesturePressable } from '#components/atoms/GesturePressable';
import {
  OnPrimaryActivityIndicator,
  Pressable,
  ThemedActivityIndicator,
} from '#components/atoms/themedComponents';
import { borderlessRipple } from '#constants/ripple';
import { useInGestureRow } from '#context/GestureRowContext';
import { toastService } from '#services/toastService';
import type { Theme } from '#theme/themes';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';

const BORDERLESS_RIPPLE = borderlessRipple(22);

export interface IconButtonProps {
  /** glyph name to render */
  name: string;
  /** tap handler */
  onPress: () => void;
  /** Accessibility label (required for screen readers) */
  accessibilityLabel: string;
  /** Additional context for screen readers */
  accessibilityHint?: string;
  /** Accessibility role (defaults to 'button') */
  accessibilityRole?: 'button' | 'imagebutton';
  /** A step of the icon ramp (default 'md'); the target stays 44pt. */
  size?: IconSizeName;
  /**
   * Named colour role. `tone` is how a caller asks for a theme colour, so a
   * themed icon button needs no `withUnistyles` wrapper of its own.
   */
  tone?: IconTone;
  /** A colour the theme does not name — a brand tint, a photo overlay. */
  color?: string;
  /** extra styling on the Pressable */
  style?: StyleProp<ViewStyle>;
  library?: IconLibrary;
  /** whether button is disabled */
  disabled?: boolean;
  /** Why it can't run: it dims, is read with the name, and a tap says it. */
  disabledReason?: string;
  /** A toggle's state, such as a pinned store; left out, the button is no toggle. */
  selected?: boolean;
  /**
   * A fill drawn at its own size, centred in the target, which stays the
   * platform floor (44 pt iOS, 48 dp Android) whatever the fill.
   */
  filled?: IconFill;
  /** A spinner in place of the glyph while the action runs; the button waits. */
  loading?: boolean;
  /**
   * Lays the button out at its drawing's size, the target overhanging it by
   * its slack, so the padding and gap around it space what is drawn. `start`
   * or `end` keeps the other side whole, as an overhang into a neighbouring
   * target would overlap it; a run of buttons is pulled at its ends by
   * `iconTargetSlack`.
   */
  pulled?: boolean | 'start' | 'end';
  /** test ID for testing */
  testID?: string;
}

/**
 * How far an `IconButton`'s target reaches past what it draws, on each side:
 * the target stays the platform floor while the glyph grows with density.
 */
export const iconTargetSlack = (
  theme: Theme,
  size: IconSizeName,
  fill?: IconFill['size'],
) =>
  (theme.sizes.touchTarget.min -
    (fill ? theme.sizes.iconFill[fill] : theme.sizes.icon[size])) /
  2;

/** A shape an `IconButton` draws its glyph on. */
export interface IconFill {
  /** A step of `theme.sizes.iconFill`. */
  size: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  tone: 'primary' | 'primaryLight' | 'background' | 'error' | 'scrim';
  /** Default `circle`. */
  shape?: 'circle' | 'rounded';
}

export const IconButton: React.FC<IconButtonProps> = ({
  name,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole = 'button',
  size = 'md',
  tone,
  color,
  style,
  library,
  disabled = false,
  disabledReason,
  selected,
  filled,
  loading = false,
  pulled = false,
  testID,
}) => {
  const inGestureRow = useInGestureRow();
  const variantStyles = styles.useVariants({
    fillTone: filled?.tone,
    fillShape: filled ? filled.shape ?? 'circle' : undefined,
  });
  const isOff = disabled || !!disabledReason;
  const handlePress = () => {
    HapticService.selection();
    if (disabledReason) toastService.info(disabledReason);
    else onPress();
  };

  const pressProps = {
    style: ({ pressed }: { pressed: boolean }) => [
      variantStyles.button,
      pressed && !disabled && variantStyles.pressed,
      pulled !== false && variantStyles.pulled(pulled, size, filled?.size),
      style,
    ],
    onPress: handlePress,
    // Pressable writes any non-null `disabled` over the state's own.
    disabled: disabled || loading || undefined,
    android_ripple: BORDERLESS_RIPPLE,
    accessibilityRole,
    accessibilityLabel: disabledReason
      ? accessibilityLabelOf(accessibilityLabel, disabledReason)
      : accessibilityLabel,
    accessibilityHint,
    accessibilityState: {
      disabled: isOff || loading,
      // Stated either way: Android keeps a state key a later render leaves out,
      // so a button once loading stays busy (react-native 0.88.2; seen on a device).
      busy: loading,
      ...(selected === undefined ? {} : { selected }),
    },
    testID,
  };
  const spinner =
    filled?.tone === 'primary' ? (
      <OnPrimaryActivityIndicator size="small" />
    ) : (
      <ThemedActivityIndicator size="small" />
    );
  const glyph = loading ? (
    spinner
  ) : (
    <Icon
      library={library}
      name={name}
      size={size}
      tone={isOff ? 'iconDisabled' : tone ?? 'iconPrimary'}
      color={isOff ? undefined : color}
    />
  );
  const icon = filled ? (
    <View style={[variantStyles.fill, variantStyles.fillBox(filled.size)]}>
      {glyph}
    </View>
  ) : (
    glyph
  );

  // Inside a swipe row, RNGH's: an RN Pressable there takes the touch, and a
  // swipe that starts on the button never moves the row.
  return inGestureRow ? (
    <GesturePressable {...pressProps}>{icon}</GesturePressable>
  ) : (
    <Pressable {...pressProps}>{icon}</Pressable>
  );
};

const styles = StyleSheet.create(theme => ({
  button: {
    minWidth: theme.sizes.touchTarget.min,
    minHeight: theme.sizes.touchTarget.min,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pressed: {
    opacity: theme.opacity.pressed,
  },
  pulled: (
    sides: true | 'start' | 'end',
    size: IconSizeName,
    fill?: IconFill['size'],
  ) => {
    const pull = -iconTargetSlack(theme, size, fill);
    return {
      marginVertical: pull,
      ...(sides !== 'end' && { marginStart: pull }),
      ...(sides !== 'start' && { marginEnd: pull }),
    };
  },
  fillBox: (size: IconFill['size']) => ({
    width: theme.sizes.iconFill[size],
    height: theme.sizes.iconFill[size],
  }),
  fill: {
    alignItems: 'center',
    justifyContent: 'center',
    variants: {
      fillTone: {
        primary: { backgroundColor: theme.colors.primary },
        primaryLight: { backgroundColor: theme.colors.primaryLight },
        background: { backgroundColor: theme.colors.background },
        error: { backgroundColor: theme.colors.validation.errorBg },
        scrim: { backgroundColor: theme.colors.overlays.dark },
      },
      fillShape: {
        circle: { borderRadius: theme.radii.full },
        rounded: { borderRadius: theme.radii.md, borderCurve: 'continuous' },
      },
    },
  },
}));
