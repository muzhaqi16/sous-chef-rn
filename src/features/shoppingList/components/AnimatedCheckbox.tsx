import React, { useState } from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { useAnimatedTheme } from '#hooks/ui/useAnimatedTheme';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useRecyclingState } from '@shopify/flash-list';
import { Icon, iconStepNear } from '#components/atoms/Icon';
import { HapticService } from '#services/haptic/HapticService';
import { toastService } from '#services/toastService';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';

// Not the themed RN re-export: nested inside the row's RNGH
// Swipeable, only RNGH's native button captures the tap. An RN Pressable is in a
// separate gesture system, so the tap fires both toggle and row navigation.
import { GesturePressable } from '#components/atoms/GesturePressable';
import { motion } from '#theme/motion';

type AnimatedCheckboxProps = {
  checked: boolean;
  itemId?: string; // Detects FlashList view recycling
  onPress?: () => void;
  size?: number;
  disabled?: boolean;
  /** Why it can't be ticked: it dims, is read with the name, and a tap says it. */
  disabledReason?: string;
  testID?: string;
  /** What the box is about — the item's name. */
  accessibilityLabel?: string;
  /**
   * Show the toggled state immediately on press (default). Set false when the
   * press only starts a deferred/confirmed action (e.g. opens a sheet), or the
   * box sticks visually checked when the user cancels.
   */
  optimistic?: boolean;
};

export const AnimatedCheckbox: React.FC<AnimatedCheckboxProps> = ({
  checked,
  itemId,
  onPress,
  size = 24,
  disabled = false,
  disabledReason,
  testID,
  accessibilityLabel,
  optimistic = true,
}) => {
  const animatedTheme = useAnimatedTheme();
  const isPressed = useSharedValue(false);
  const isDisabled = disabled || !!disabledReason;
  const variantStyles = styles.useVariants({ disabled: isDisabled });

  // useRecyclingState auto-resets on itemId change; onReset clears the shared
  // value synchronously during render, before paint.
  const [pendingChecked, setPendingChecked] = useRecyclingState<boolean | null>(
    null,
    [itemId],
    () => {
      isPressed.set(false);
    },
  );

  const visuallyChecked = pendingChecked ?? checked;

  const [prevChecked, setPrevChecked] = useState(checked);
  if (checked !== prevChecked) {
    setPrevChecked(checked);
    if (pendingChecked !== null && checked === pendingChecked) {
      setPendingChecked(null);
    }
  }

  const animatedStyle = useAnimatedStyle(() => {
    const baseScale = visuallyChecked ? 1.05 : 1;
    const pressScale = isPressed.get() ? 0.9 : 1;
    return {
      backgroundColor: withTiming(
        visuallyChecked ? animatedTheme.get().colors.primary : 'transparent',
        { duration: motion.timing.INSTANT, easing: motion.easing.standard },
      ),
      // The outline is the unchecked box's only edge, so it takes 3:1 (WCAG
      // 1.4.11); `border` is 1.45:1 on the row.
      borderColor: withTiming(
        visuallyChecked
          ? animatedTheme.get().colors.primary
          : animatedTheme.get().colors.textTertiary,
        { duration: motion.timing.INSTANT, easing: motion.easing.standard },
      ),
      transform: [
        {
          scale: withTiming(baseScale * pressScale, {
            duration: motion.timing.INSTANT,
            easing: motion.easing.standard,
          }),
        },
      ],
    };
  });

  const handlePressIn = () => {
    if (!isDisabled) {
      isPressed.set(true);
      HapticService.light();
    }
  };

  const handlePressOut = () => {
    if (!isDisabled) {
      isPressed.set(false);
    }
  };

  // The caller owns the timing of the real state change.
  const handlePress = () => {
    if (disabledReason) {
      toastService.info(disabledReason);
      return;
    }
    if (disabled) return;

    if (optimistic) {
      setPendingChecked(!checked);
    }

    onPress?.();
  };

  return (
    <GesturePressable
      onPress={handlePress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      // Pressable writes any non-null `disabled` over the state's own.
      disabled={disabled || undefined}
      style={[variantStyles.pressable, variantStyles.target(size)]}
      accessibilityRole="checkbox"
      accessibilityLabel={
        disabledReason
          ? accessibilityLabelOf(accessibilityLabel, disabledReason)
          : accessibilityLabel
      }
      accessibilityState={{ checked: !!visuallyChecked, disabled: isDisabled }}
      testID={testID}
    >
      <Animated.View
        style={[
          variantStyles.container,
          { width: size, height: size },
          animatedStyle,
        ]}
      >
        {!!visuallyChecked && (
          <Icon
            name="checkmark"
            size={iconStepNear(size * 0.66)}
            tone="onPrimary"
          />
        )}
      </Animated.View>
    </GesturePressable>
  );
};

const styles = StyleSheet.create(theme => ({
  // The target is the floor, laid out at the box's size and pulled by its
  // slack: the gap to the thumbnail takes the end, the row's inset the rest.
  target: (size: number) => {
    const slack = theme.sizes.touchTarget.min - size;
    const end = Math.min(theme.layout.rowSlotGap, slack);
    return {
      minWidth: theme.sizes.touchTarget.min,
      minHeight: theme.sizes.touchTarget.min,
      justifyContent: 'center',
      paddingStart: slack - end,
      marginStart: end - slack,
      marginEnd: -end,
      marginVertical: -slack / 2,
    };
  },
  pressable: {
    variants: {
      disabled: {
        true: { opacity: theme.opacity.disabled },
        false: { opacity: 1 },
      },
    },
  },
  container: {
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: theme.radii.smPlus,
    borderWidth: theme.borderWidth.medium,
  },
}));
