import React from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { useTranslation, type TranslationKey } from '#i18n';

import { Pressable } from '#components/atoms/themedComponents';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedReaction,
  withTiming,
  withSequence,
  type SharedValue,
} from 'react-native-reanimated';
import { StyleSheet } from 'react-native-unistyles';

import { Icon } from '#components/atoms/Icon';
import type { BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';
import { Text } from '#components/atoms/Text';
import type { TabIconPair } from '#features/types';
import { motion } from '#theme/motion';
import { kitTestIDs } from '#components/testIDs';
import { TAB_BAR_HEIGHT } from '#constants/layout';

/** Shown when a route arrives with no appearance entry — a wiring mistake, not
 *  a state the app should reach, so it renders as one rather than crashing. */
const UNKNOWN_TAB_ICON: TabIconPair = {
  active: 'help-circle',
  inactive: 'help-circle',
};

/**
 * The share of its size a label is measured at. Android enlarges small text
 * more than large, so a width measured at full size is too small for the label
 * once shrunk; one measured small is never less than what is drawn.
 */
const MEASURED_AT = 0.5;

interface TabItemProps {
  route: {
    key: string;
    name: string;
    params?: object;
  };
  isFocused: boolean;
  options: Pick<BottomTabNavigationOptions, 'tabBarAccessibilityLabel'>;
  onPress: () => void;
  /** Icons for this tab, from the owning feature's manifest. */
  icon?: TabIconPair;
  /** The label's i18n key, from the owning feature's manifest. */
  titleKey?: TranslationKey<'common'>;
  showLabel: boolean;
  /**
   * The share of its size every label is drawn at, so all five match: `null`
   * until each tab has measured its label.
   */
  labelScale: number | null;
  /** The width this tab gives its label. */
  onLabelRoom: (width: number) => void;
  /** The label's width at its full size. */
  onLabelWidth: (width: number) => void;
  activeTabIndex: SharedValue<number>;
  tabIndex: number;
}

export const TabItem: React.FC<TabItemProps> = ({
  route,
  isFocused,
  options,
  onPress,
  icon = UNKNOWN_TAB_ICON,
  titleKey,
  showLabel,
  labelScale,
  onLabelRoom,
  onLabelWidth,
  activeTabIndex,
  tabIndex,
}) => {
  const { t } = useTranslation('common');
  const iconScale = useSharedValue(isFocused ? 1.2 : 1);

  useAnimatedReaction(
    () => activeTabIndex.get() === tabIndex,
    (isActive, prevIsActive) => {
      if (isActive !== prevIsActive) {
        iconScale.set(
          withTiming(isActive ? 1.2 : 1, {
            duration: motion.timing.FAST,
            easing: motion.easing.emphasized,
          }),
        );
      }
    },
  );

  const handlePress = () => {
    iconScale.set(
      withSequence(
        withTiming(0.85, {
          duration: motion.timing.MICRO,
          easing: motion.easing.emphasized,
        }),
        withTiming(1.2, {
          duration: motion.timing.MICRO,
          easing: motion.easing.emphasized,
        }),
      ),
    );
    onPress();
  };

  const animatedIconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: iconScale.get() }],
  }));

  // Resolving the manifest's key here is what re-labels the tab on a language change.
  const label = titleKey ? t(titleKey) : route.name;
  const measureRoom = (event: LayoutChangeEvent) =>
    onLabelRoom(event.nativeEvent.layout.width);
  const measureLabel = (event: LayoutChangeEvent) =>
    onLabelWidth(event.nativeEvent.layout.width / MEASURED_AT);
  // `tone` routes through withUnistyles(Ionicons), so a theme change re-renders
  // only the Icon, not the whole tab.
  const renderIcon = () => (
    <Icon
      name={isFocused ? icon.active : icon.inactive}
      size="md"
      tone={isFocused ? 'primary' : 'onNavigation'}
    />
  );

  return (
    <Pressable
      testID={kitTestIDs.tab(route.name)}
      accessibilityRole="button"
      accessibilityState={isFocused ? { selected: true } : {}}
      // Named even when Navigation Labels hides the caption.
      accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
      onPress={handlePress}
      style={styles.tabItem}
    >
      <Animated.View style={animatedIconStyle}>{renderIcon()}</Animated.View>
      {!!showLabel && (
        <View style={styles.labelSlot} onLayout={measureRoom}>
          <Text
            role="caption"
            numberOfLines={1}
            style={[
              styles.tabLabel,
              styles.tabLabelSize(labelScale ?? 1),
              labelScale === null && styles.tabLabelPending,
              isFocused && styles.tabLabelFocused,
            ]}
          >
            {label}
          </Text>
        </View>
      )}
      {!!showLabel && (
        // The label measured whole: ten tabs wide, a row lays it out whole
        // where its tab would clip it.
        <View
          style={styles.labelMeasure}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Text
            role="caption"
            numberOfLines={1}
            style={[styles.tabLabel, styles.tabLabelSize(MEASURED_AT)]}
            onLayout={measureLabel}
          >
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
};

TabItem.displayName = 'TabItem';

const styles = StyleSheet.create(theme => ({
  tabItem: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: TAB_BAR_HEIGHT,
    minWidth: theme.sizes.touchTarget.sm,
    // Labels that fill their tabs keep a gap, and enlarged text that grows the
    // bar keeps its icons off the edge.
    paddingHorizontal: theme.spacing['2xs'],
    paddingVertical: theme.spacing.sm,
  },
  tabLabel: {
    color: theme.colors.onNavigation,
    marginTop: theme.spacing.xs,
    // A label too wide to fit takes the full tab width, where the default left
    // alignment puts it off to one side of its own icon — so centre it.
    textAlign: 'center',
    // The shared `body` variant's 24px leading is twice the glyph height at the
    // 12px tab font, padding the box and pushing the group upward. The 1.3 ratio
    // hugs the glyph, leaves room for descenders, and scales with the preference.
    includeFontPadding: false,
  },
  tabLabelFocused: {
    color: theme.colors.primaryText,
  },
  // Size and leading together, so every label sits on one baseline.
  tabLabelSize: (scale: number) => ({
    fontSize: theme.type.caption.fontSize * scale,
    lineHeight: theme.type.caption.lineHeight * scale,
  }),
  tabLabelPending: {
    opacity: 0,
  },
  labelSlot: {
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  labelMeasure: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '1000%',
    flexDirection: 'row',
    opacity: 0,
  },
}));
