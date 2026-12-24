import React from 'react';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { PressableScale } from '#components/atoms/PressableScale';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import type { AddButtonProps } from './types';
import { kitTestIDs } from '#components/testIDs';

export const AddButton: React.FC<AddButtonProps> = ({
  onPress,
  icon = 'add',
  iconLibrary,
  disabledReason,
  menuOpen,
  menuProgress,
}) => {
  const { t } = useTranslation('common');
  const disabled = !!disabledReason;
  const variantStyles = styles.useVariants({ disabled });

  const glyphStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${(menuProgress?.get() ?? 0) * 45}deg` }],
  }));
  const hasMenu = menuOpen !== undefined;

  return (
    <PressableScale
      testID={kitTestIDs.tabBarAddButton}
      onPress={onPress}
      activeScale={0.9}
      haptic="medium"
      style={variantStyles.addButton}
      accessibilityRole="button"
      accessibilityLabel={
        menuOpen
          ? t('labels.close')
          : accessibilityLabelOf(t('labels.add'), disabledReason)
      }
      accessibilityHint={
        hasMenu ? t('tabBar.addMenuHint') : t('tabBar.actionButtonHint')
      }
      accessibilityState={{
        disabled,
        ...(hasMenu && { expanded: menuOpen }),
      }}
    >
      <Animated.View style={glyphStyle}>
        <Icon name={icon} size="md" tone="onPrimary" library={iconLibrary} />
      </Animated.View>
    </PressableScale>
  );
};

const styles = StyleSheet.create(theme => ({
  addButton: {
    width: theme.sizes.fab.md,
    height: theme.sizes.fab.md,
    borderRadius: theme.radii.full,
    // Primary CTA — follows the user's selected App Color so the + button
    // matches the active tab icon highlight and other primary-tinted surfaces.
    backgroundColor: theme.colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    // Shadow for elevated effect
    boxShadow: [
      {
        offsetX: 0,
        offsetY: theme.spacing.xs,
        blurRadius: theme.radii.md,
        spreadDistance: 0,
        color: `${theme.colors.primary}4D`,
      },
    ],
    variants: {
      disabled: {
        true: {
          opacity: 0.4,
          ...theme.shadows.none,
        },
      },
    },
  },
}));
