import React, { useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  BackHandler,
  ScrollView,
  View,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';
import Animated, {
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import { StyleSheet } from 'react-native-unistyles';
import { Pressable } from '#components/atoms/themedComponents';
import { Text } from '#components/atoms/Text';
import { Icon } from '#components/atoms/Icon';
import { useModalPresence } from '#components/providers/OverlayBackdropProvider';
import { SHEET } from '#constants/animations';
import { useAnimatedTheme } from '#hooks/ui/useAnimatedTheme';
import { usePageColumn } from '#hooks/ui/usePageColumn';
import { motion } from '#theme/motion';
import type { TabBarAddAction } from '#context/TabBarActionsContext';
import { kitTestIDs } from '#components/testIDs';

interface AddMenuProps {
  actions: readonly TabBarAddAction[];
  open: boolean;
  /** 0 closed → 1 open, eased: the scrim's opacity. */
  fade: SharedValue<number>;
  /** Distance from the window's bottom to the `+`. */
  buttonBottom: number;
  /** The `+`'s own `right`, further in beside the bar. */
  buttonRightStyle?: React.ComponentProps<typeof Animated.View>['style'];
  onClose: () => void;
}

const STAGGER_MS = 30;

/**
 * The `+`'s menu, with the `+` on top as its close control. It paints its own
 * scrim because the global backdrop renders above the whole navigation tree,
 * and so above the `+`.
 */
export const AddMenu: React.FC<AddMenuProps> = ({
  actions,
  open,
  fade,
  buttonBottom,
  buttonRightStyle,
  onClose,
}) => {
  const firstEntryRef = useRef<ViewInstance>(null);
  const scrollerRef = useRef<ScrollViewInstance>(null);
  const { width: pageWidth } = usePageColumn();
  useModalPresence(open);

  useEffect(() => {
    if (!open) return;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        onClose();
        return true;
      },
    );
    const first = firstEntryRef.current;
    if (first) AccessibilityInfo.sendAccessibilityEvent(first, 'focus');
    return () => subscription.remove();
  }, [open, onClose]);

  // The bar's layer, so the scrim covers the bar and not the `+`.
  const animatedTheme = useAnimatedTheme();
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: fade.get() * SHEET.BACKDROP_OPACITY,
    zIndex: animatedTheme.get().zIndex.overlay,
  }));

  // Listed nearest the `+` first, so the first entry sits lowest.
  const stacked = [...actions].reverse();

  return (
    <>
      {/* Never a screen-reader stop: the `+`, now Close, and Back dismiss it. */}
      <Animated.View
        style={[StyleSheet.absoluteFill, scrimStyle]}
        pointerEvents={open ? 'auto' : 'none'}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        <Pressable
          testID={kitTestIDs.tabBarAddMenuScrim}
          style={styles.scrim}
          onPress={onClose}
          accessible={false}
        />
      </Animated.View>
      {open ? (
        <Animated.View
          style={[styles.menu(buttonBottom), buttonRightStyle]}
          pointerEvents="box-none"
        >
          <ScrollView
            ref={scrollerRef}
            testID={kitTestIDs.tabBarAddMenu}
            accessibilityRole="menu"
            style={styles.scroller}
            contentContainerStyle={styles.entries}
            // Opens on the entry nearest the `+`.
            onContentSizeChange={() =>
              scrollerRef.current?.scrollToEnd({ animated: false })
            }
          >
            {stacked.map((action, index) => (
              <Animated.View
                key={action.key}
                entering={FadeInDown.duration(motion.timing.FAST).delay(
                  (stacked.length - 1 - index) * STAGGER_MS,
                )}
                exiting={FadeOut.duration(motion.timing.INSTANT)}
              >
                <Pressable
                  ref={index === stacked.length - 1 ? firstEntryRef : undefined}
                  testID={
                    action.testID ?? kitTestIDs.tabBarAddAction(action.key)
                  }
                  style={styles.entry(pageWidth)}
                  disabled={!!action.disabledReason}
                  accessibilityRole="menuitem"
                  accessibilityLabel={
                    action.disabledReason
                      ? `${action.label}, ${action.disabledReason}`
                      : action.label
                  }
                  accessibilityState={{ disabled: !!action.disabledReason }}
                  onPress={() => {
                    onClose();
                    action.onPress();
                  }}
                >
                  <View style={styles.labelPill}>
                    <Text
                      role="label"
                      tone={action.disabledReason ? 'tertiary' : 'primary'}
                    >
                      {action.label}
                    </Text>
                    {action.disabledReason ? (
                      <Text role="footnote" tone="secondary">
                        {action.disabledReason}
                      </Text>
                    ) : null}
                  </View>
                  <View
                    style={[
                      styles.entryButton,
                      action.disabledReason ? styles.entryButtonDisabled : null,
                    ]}
                  >
                    <Icon
                      name={action.icon}
                      library={action.iconLibrary}
                      size="md"
                      tone={action.disabledReason ? 'iconDisabled' : 'primary'}
                    />
                  </View>
                </Pressable>
              </Animated.View>
            ))}
          </ScrollView>
        </Animated.View>
      ) : null}
    </>
  );
};

const styles = StyleSheet.create((theme, rt) => ({
  scrim: {
    flex: 1,
    backgroundColor: theme.colors.black,
  },
  // From the status bar down to the `+`: the most the entries can take.
  menu: (buttonBottom: number) => ({
    position: 'absolute',
    top: rt.insets.top,
    bottom: buttonBottom + theme.sizes.fab.md,
    left: rt.insets.left,
    right: theme.layout.pageGutter,
    zIndex: theme.zIndex.overlay,
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
  }),
  scroller: {
    flexGrow: 0,
    flexShrink: 1,
    // Each entry's button is centred over the `+`.
    marginRight:
      (theme.sizes.fab.md - theme.sizes.fab.sm) / 2 - theme.spacing.md,
  },
  // The padding keeps the entries' shadows inside the scroller's clip.
  entries: {
    alignItems: 'flex-end',
    gap: theme.spacing.md,
    padding: theme.spacing.md,
  },
  // As wide as the page allows, so a long label wraps: the scroller takes its
  // width from its content.
  entry: (pageWidth: number) => ({
    maxWidth:
      pageWidth -
      rt.insets.left -
      rt.insets.right -
      theme.layout.pageGutter * 2 -
      (theme.sizes.fab.md - theme.sizes.fab.sm) / 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  }),
  labelPill: {
    flexShrink: 1,
    alignItems: 'flex-end',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    ...theme.shadows.md,
  },
  entryButton: {
    width: theme.sizes.fab.sm,
    height: theme.sizes.fab.sm,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    ...theme.shadows.md,
  },
  entryButtonDisabled: {
    ...theme.shadows.none,
  },
}));
