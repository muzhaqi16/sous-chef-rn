import React, { useLayoutEffect, useState } from 'react';
import {
  View,
  type LayoutChangeEvent,
  type TextLayoutEvent,
} from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { kitTestIDs } from '#components/testIDs';
import { StyleSheet, UnistylesRuntime } from 'react-native-unistyles';
import { AnimatedText } from '#components/atoms/Text';
import { useAnimatedTheme } from '#hooks/ui/useAnimatedTheme';
import { useTextScale } from '#hooks/ui/useTextEnlarged';
import Animated, {
  useSharedValue,
  useDerivedValue,
  useAnimatedStyle,
  withSpring,
  interpolateColor,
  type DerivedValue,
} from 'react-native-reanimated';
import { HapticService } from '#services/haptic/HapticService';
import { Label } from '#components/atoms/Label';
import { motion } from '#theme/motion';

const identity = <T extends string>(v: T): string => v;

/**
 * How wide the widest word a label's lines break inside is, 0 when none does: a
 * wrapped line's text keeps the space or hyphen it broke at (react-native
 * 0.88.2: Android's `getLineEnd`, iOS's line fragment range; Android emulator,
 * iOS simulator; no probe).
 */
const brokenWordWidth = (
  lines: TextLayoutEvent['nativeEvent']['lines'],
): number => {
  let widest = 0;
  let word = 0;
  lines.forEach((line, index) => {
    const isBroken = word > 0;
    word += line.width;
    const goesOn = index < lines.length - 1 && !/[\s\u00AD-]$/.test(line.text);
    if (goesOn) return;
    if (isBroken) widest = Math.max(widest, word);
    word = 0;
  });
  return widest;
};

/**
 * What a screen reader calls the group: the label drawn above it, or, under a
 * heading the caller draws itself, a name only a screen reader reads.
 */
type SegmentedControlName =
  | { label: string; required?: boolean; accessibilityLabel?: never }
  | { label?: never; required?: never; accessibilityLabel: string };

type SegmentedControlProps<T extends string> = SegmentedControlName & {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  formatLabel?: (value: T) => string;
  testID?: string;
  size?: 'default' | 'compact';
};

interface SegmentedTabProps<T extends string> {
  option: T;
  index: number;
  selected: boolean;
  isCompact: boolean;
  formatLabel: (value: T) => string;
  onPress: () => void;
  indicatorX: DerivedValue<number>;
  tabWidth: number;
  stacked: boolean;
  onLabelLayout: (event: TextLayoutEvent) => void;
  testID?: string;
}

/** Individual tab with animated text color that reacts to the sliding indicator. */
const SegmentedTab = <T extends string>({
  option,
  index,
  selected,
  isCompact,
  formatLabel,
  onPress,
  indicatorX,
  tabWidth,
  stacked,
  onLabelLayout,
  testID,
}: SegmentedTabProps<T>) => {
  const animatedTheme = useAnimatedTheme();

  const textAnimatedStyle = useAnimatedStyle(() => {
    if (stacked) {
      return {
        color: selected
          ? animatedTheme.get().colors.onPrimary
          : animatedTheme.get().colors.textPrimary,
      };
    }
    const tabCenter = index * tabWidth + tabWidth / 2;
    const indicatorCenter = indicatorX.get() + tabWidth / 2;
    const distance = Math.abs(tabCenter - indicatorCenter);
    const progress = Math.min(distance / Math.max(tabWidth, 1), 1);

    return {
      color: interpolateColor(
        progress,
        [0, 0.5],
        [
          animatedTheme.get().colors.onPrimary,
          animatedTheme.get().colors.textPrimary,
        ],
      ),
    };
  });

  const variantStyles = styles.useVariants({
    compact: isCompact,
    stacked,
    selected,
  });

  return (
    // A value picked inside a form: one radio of a group, not a tab.
    <AppPressable
      style={variantStyles.segment}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      testID={testID}
    >
      <AnimatedText
        style={[variantStyles.segmentText, textAnimatedStyle]}
        numberOfLines={2}
        onTextLayout={onLabelLayout}
      >
        {formatLabel(option)}
      </AnimatedText>
    </AppPressable>
  );
};

/** Segmented control over any string enum or array, with a spring-driven pill. */
export const SegmentedControl = <T extends string>({
  label,
  accessibilityLabel,
  options,
  value,
  onChange,
  formatLabel = identity,
  required,
  testID,
  size = 'default',
}: SegmentedControlProps<T>) => {
  const isCompact = size === 'compact';
  const textScale = useTextScale();
  const [contentWidth, setContentWidth] = useState(0);
  // The width a row needs at this text size, known once a label broke inside a
  // word. In less the segments stack, each the control's full width. A turning
  // window breaks labels at a width `onLayout` never reports, so a break alone
  // does not say the row is too narrow. (react-native 0.88.2; iOS simulator)
  const [rowNeeds, setRowNeeds] = useState({ textScale, width: 0 });
  const stacked =
    rowNeeds.textScale === textScale && contentWidth < rowNeeds.width;
  const handleLabelLayout = (event: TextLayoutEvent) => {
    const word = brokenWordWidth(event.nativeEvent.lines);
    if (word === 0) return;
    const { spacing } = UnistylesRuntime.getTheme();
    const segment = Math.ceil(word) + 1 + 2 * spacing.xs;
    const width = segment * options.length;
    setRowNeeds(last =>
      last.textScale === textScale && last.width >= width
        ? last
        : { textScale, width },
    );
  };

  const tabWidth = contentWidth > 0 ? contentWidth / options.length : 0;
  const selectedIndex = Math.max(0, options.indexOf(value));

  // The resting position derives from selection and measured width, so it is
  // right on the first measured frame and after a relayout. `offset` is only a
  // slide delta, seeded with the distance back to the old segment, sprung to 0.
  const offset = useSharedValue(0);
  const indicatorX = useDerivedValue(
    () => selectedIndex * tabWidth + offset.get(),
  );

  // Seeded in a layout effect, not the render body, so no SharedValue is written
  // during render; the prior index lives in a SharedValue so reading it here costs
  // no re-render. Only the transient slide — `indicatorX` owns the resting spot.
  const prevIndexSV = useSharedValue(selectedIndex);
  useLayoutEffect(() => {
    const fromIndex = prevIndexSV.get();
    if (fromIndex === selectedIndex) return;
    prevIndexSV.set(selectedIndex);
    if (tabWidth > 0) {
      offset.set((fromIndex - selectedIndex) * tabWidth);
      offset.set(withSpring(0, motion.spring.GENTLE));
    }
  }, [selectedIndex, tabWidth, offset, prevIndexSV]);

  const animatedTheme = useAnimatedTheme();

  const indicatorAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.get() }],
    width: tabWidth,
    // Width is 0 until measured; the opacity gate keeps the always-mounted pill
    // from painting at the left edge before the first measurement.
    opacity: tabWidth > 0 ? 1 : 0,
    borderRadius: animatedTheme.get().radii.md,
    backgroundColor: animatedTheme.get().colors.primary,
  }));

  const handleLayout = (event: LayoutChangeEvent) => {
    setContentWidth(event.nativeEvent.layout.width - 2);
  };

  const variantStyles2 = styles.useVariants({ compact: isCompact, stacked });

  return (
    <View style={variantStyles2.labelled} testID={testID}>
      {label ? <Label required={required}>{label}</Label> : null}
      <View
        style={variantStyles2.segmentedControl}
        onLayout={handleLayout}
        // Kept as a node: Fabric flattens a layout-only View, group role and all.
        collapsable={false}
        accessibilityRole="radiogroup"
        accessibilityLabel={label ?? accessibilityLabel}
      >
        {stacked ? null : (
          <Animated.View
            style={[variantStyles2.indicator, indicatorAnimatedStyle]}
          />
        )}
        {options.map((option, index) => (
          <SegmentedTab
            key={option}
            option={option}
            index={index}
            selected={index === selectedIndex}
            isCompact={isCompact}
            formatLabel={formatLabel}
            onPress={() => {
              HapticService.selection();
              onChange(option);
            }}
            indicatorX={indicatorX}
            tabWidth={tabWidth}
            stacked={stacked}
            onLabelLayout={handleLabelLayout}
            testID={
              testID === undefined
                ? undefined
                : kitTestIDs.segmentedOption(testID, option)
            }
          />
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  // A label over its control: the field spaces them, the label carries no margin.
  labelled: {
    gap: theme.spacing.sm,
  },
  segmentedControl: {
    flexDirection: 'row',
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: theme.colors.surface,
    variants: {
      stacked: {
        true: { flexDirection: 'column' },
      },
    },
  },
  indicator: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    borderCurve: 'continuous',
  },
  // Drawn at the platform floor even when compact: the control clips, so no
  // touch reaches past it to make up a shorter segment.
  segment: {
    flex: 1,
    minHeight: theme.sizes.touchTarget.min,
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    variants: {
      compact: {
        true: { paddingVertical: theme.spacing.sm },
      },
      stacked: {
        true: { flex: 0 },
      },
      selected: {
        true: {},
      },
    },
    // Stacked, the selected segment draws its own fill in place of the pill.
    compoundVariants: [
      {
        stacked: true,
        selected: true,
        styles: { backgroundColor: theme.colors.primary },
      },
    ],
  },
  segmentText: {
    ...theme.type.label,
    textAlign: 'center',
  },
}));
