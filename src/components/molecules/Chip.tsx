import React, { useState } from 'react';
import { View, type LayoutChangeEvent, type TextStyle } from 'react-native';
import { Pressable } from '#components/atoms/themedComponents';
import { Icon, type IconName } from '#components/atoms/Icon';
import { ThemeEpochSentinel } from '#components/atoms/ThemeEpochSentinel';
import { StyleSheet } from 'react-native-unistyles';
import { useAnimatedTheme } from '#hooks/ui/useAnimatedTheme';
import { CachedImage } from '#components/atoms/CachedImage';
import Animated, {
  type SharedValue,
  interpolate,
  interpolateColor,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { HapticService } from '#services/haptic/HapticService';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { motion } from '#theme/motion';
import type { Theme } from '#theme/themes';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const CHECKMARK_PATH = 'M3 7.5 L6 10.5 L11 4.5';
const CHECKMARK_LENGTH = 12;

const CHECK_SIZE = 14;
// Figures of one width, so a count changing never shifts the chip.
const TABULAR_FIGURES: TextStyle = { fontVariant: ['tabular-nums'] };

type ChipProps = {
  label: string;
  onPress: () => void;
  /**
   * A filter chip, single- or multi-select alike: selected draws the check
   * (Material 3's filter chip). Left out, the chip is an action.
   */
  selected?: boolean;
  /** An input chip: pressing it removes it, and a trailing close says so. */
  removable?: boolean;
  icon?: IconName;
  disabled?: boolean;
  imageUrl?: string;
  /** As tall as a chip with a photo, for a list where some have none. */
  reserveImageHeight?: boolean;
  /** A second line under the label, such as a plan's dates. */
  detail?: string;
  /** How many it holds, in a badge so it never reads as part of the label. */
  count?: number;
  /** Defaults to the label; a removable chip names what pressing removes. */
  accessibilityLabel?: string;
  testID?: string;
  onLayout?: (event: LayoutChangeEvent) => void;
};

/** The kit's one chip: its selection, haptic and radius are the same everywhere. */
/**
 * A chip's count as a pill, so it never reads as part of the label: grey on a
 * white chip, the brand fill with white figures on a selected one, crossing
 * with the chip's own fill on the same progress.
 */
const ChipCount: React.FC<{
  count: number;
  progress: SharedValue<number>;
}> = ({ count, progress }) => {
  const animatedTheme = useAnimatedTheme();
  const pillStyle = useAnimatedStyle(() => {
    const theme = animatedTheme.get();
    return {
      marginLeft: theme.spacing.xs,
      minWidth: theme.sizes.icon.sm,
      paddingHorizontal: theme.spacing.xs,
      borderRadius: theme.radii.full,
      alignItems: 'center',
      backgroundColor: interpolateColor(
        progress.get(),
        [0, 1],
        [theme.colors.surfaceVariant, theme.colors.primary],
      ),
    };
  });
  const figuresStyle = useAnimatedStyle(() => {
    const theme = animatedTheme.get();
    return {
      ...theme.type.footnoteStrong,
      color: interpolateColor(
        progress.get(),
        [0, 1],
        [theme.colors.textSecondary, theme.colors.onPrimary],
      ),
    };
  });
  return (
    <Animated.View style={pillStyle}>
      <Animated.Text style={[TABULAR_FIGURES, figuresStyle]}>
        {String(count)}
      </Animated.Text>
    </Animated.View>
  );
};

/**
 * How far a one-line chip's touch target reaches past the chip it draws, above
 * and below: the target is the platform floor, the chip its label plus its
 * padding and border. A strip pulls by it, so space is measured to the chip.
 */
export const chipTargetSlack = (theme: Theme) =>
  (theme.sizes.touchTarget.min -
    (theme.type.label.lineHeight +
      2 * (theme.spacing.xsPlus + theme.borderWidth.thin))) /
  2;

export const Chip: React.FC<ChipProps> = ({
  label,
  onPress,
  selected,
  removable = false,
  icon,
  disabled = false,
  imageUrl,
  reserveImageHeight = false,
  detail,
  count,
  accessibilityLabel,
  testID,
  onLayout,
}) => {
  const isSelected = selected === true;
  const animatedTheme = useAnimatedTheme();

  // Drive selection animations via shared value — only animates when selected truly changes
  const selectedProgress = useSharedValue(isSelected ? 1 : 0);
  const [prevSelected, setPrevSelected] = useState(isSelected);
  if (isSelected !== prevSelected) {
    setPrevSelected(isSelected);
    selectedProgress.set(
      withTiming(isSelected ? 1 : 0, {
        duration: motion.timing.STANDARD,
        easing: motion.easing.standard,
      }),
    );
  }

  const handlePress = () => {
    if (disabled) return;
    HapticService.light();
    onPress();
  };

  // The surface: its theme geometry and its selection colours, one style.
  // paddingRight is fixed — the LinearTransition layout animation handles
  // spacing when the checkmark appears, avoiding a non-GPU layout recalc.
  const animatedContainerStyle = useAnimatedStyle(() => {
    const theme = animatedTheme.get();
    return {
      borderRadius: theme.radii['2xl'],
      borderWidth: theme.borderWidth.thin,
      paddingVertical: theme.spacing.xsPlus,
      paddingHorizontal: theme.spacing.sm,
      minHeight: reserveImageHeight
        ? theme.sizes.icon.md +
          2 * (theme.spacing.xsPlus + theme.borderWidth.thin)
        : 0,
      borderColor: interpolateColor(
        selectedProgress.get(),
        [0, 1],
        [theme.colors.border, theme.colors.primary],
      ),
      backgroundColor: interpolateColor(
        selectedProgress.get(),
        [0, 1],
        [theme.colors.surface, theme.colors.primaryLight],
      ),
      opacity: disabled ? theme.opacity.disabled : 1,
    };
  });

  // Selected, the text sits on the primaryLight fill, so it reads that fill's
  // own foreground.
  const animatedTextStyle = useAnimatedStyle(() => {
    const theme = animatedTheme.get();
    return {
      ...theme.type.label,
      color: interpolateColor(
        selectedProgress.get(),
        [0, 1],
        [theme.colors.chipText, theme.colors.onPrimaryLight],
      ),
    };
  });

  const animatedDetailStyle = useAnimatedStyle(() => {
    const theme = animatedTheme.get();
    return {
      ...theme.type.caption,
      color: interpolateColor(
        selectedProgress.get(),
        [0, 1],
        [theme.colors.textSecondary, theme.colors.onPrimaryLight],
      ),
    };
  });

  // The check's slot opens and closes with the selection itself, so the chip
  // grows and shrinks in one motion with its colours: the check never mounts,
  // and nothing fades over the count as the chip narrows.
  const checkSlotStyle = useAnimatedStyle(() => {
    const shown = selectedProgress.get();
    return {
      width: CHECK_SIZE * shown,
      marginLeft: animatedTheme.get().spacing.sm * shown,
      opacity: shown,
      overflow: 'hidden',
    };
  });

  // SVG checkmark draw-on animation driven by same shared value.
  // Stroke color is read from animatedTheme so it stays reactive without a
  // useUnistyles() subscription on the parent.
  const checkmarkAnimatedProps = useAnimatedProps(() => {
    return {
      strokeDashoffset: interpolate(
        selectedProgress.get(),
        [0, 1],
        [CHECKMARK_LENGTH, 0],
      ),
      stroke: animatedTheme.get().colors.onPrimaryLight,
    };
  });

  return (
    <View onLayout={onLayout}>
      <Pressable
        onPress={handlePress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={
          accessibilityLabel ??
          accessibilityLabelOf(
            label,
            detail,
            count === undefined ? undefined : String(count),
          )
        }
        accessibilityState={
          selected === undefined ? { disabled } : { selected, disabled }
        }
        testID={testID}
        style={({ pressed }) => [styles.target, pressed && styles.pressed]}
      >
        <Animated.View style={[styles.chip, animatedContainerStyle]}>
          {/* The icons below are themed, under an animated surface. */}
          <ThemeEpochSentinel />
          {!!icon && (
            <View style={styles.leadingIcon}>
              <Icon
                name={icon}
                size="xs"
                tone={isSelected ? 'onPrimaryLight' : 'textSecondary'}
              />
            </View>
          )}
          {!!imageUrl && (
            <CachedImage uri={imageUrl} style={styles.image} displaySize={24} />
          )}
          {detail ? (
            <View>
              <Animated.Text style={animatedTextStyle}>{label}</Animated.Text>
              <Animated.Text style={animatedDetailStyle}>
                {detail}
              </Animated.Text>
            </View>
          ) : (
            <Animated.Text style={animatedTextStyle}>{label}</Animated.Text>
          )}
          {count === undefined ? null : (
            <ChipCount count={count} progress={selectedProgress} />
          )}
          {removable ? (
            <View style={styles.iconContainer}>
              <Icon name="close-circle" size="xs" tone="textSecondary" />
            </View>
          ) : null}
          <Animated.View style={checkSlotStyle}>
            <Svg
              width={CHECK_SIZE}
              height={CHECK_SIZE}
              viewBox={`0 0 ${CHECK_SIZE} ${CHECK_SIZE}`}
            >
              <AnimatedPath
                d={CHECKMARK_PATH}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
                strokeDasharray={CHECKMARK_LENGTH}
                animatedProps={checkmarkAnimatedProps}
              />
            </Svg>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  pressed: {
    opacity: theme.opacity.pressed,
  },
  // The touch target is the platform floor; the chip is drawn at its own height.
  target: {
    minHeight: theme.sizes.touchTarget.min,
    justifyContent: 'center',
  },
  chip: {
    alignItems: 'center',
    borderCurve: 'continuous',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  image: {
    width: theme.sizes.icon.md,
    height: theme.sizes.icon.md,
    borderRadius: theme.radii.lg,
    borderCurve: 'continuous',
    marginRight: theme.spacing.sm,
  },
  iconContainer: {
    marginLeft: theme.spacing.sm,
  },
  leadingIcon: {
    marginRight: theme.spacing.xs,
  },
}));
