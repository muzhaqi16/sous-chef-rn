import React from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
// Not the themed RN re-export: nested inside the row's RNGH
// Swipeable, only RNGH's native button captures the tap. An RN Pressable is in a
// separate gesture system, so the tap fires both edit and row navigation.
import { GesturePressable } from '#components/atoms/GesturePressable';
import { StyleSheet } from 'react-native-unistyles';
import type { RowThemeColors } from '#components/atoms/rowTheme';
import {
  formatQuantityForDisplay,
  formatQuantityWithUnit,
  type QuantityNotation,
} from '#utils/formatQuantity';
import { Text } from '#components/atoms/Text';
import { toastService } from '#services/toastService';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';

interface QuantityBadgeProps {
  testID?: string;
  quantity: number;
  quantityInput?: string | null;
  notation?: QuantityNotation;
  unit?: string | null;
  onPress: () => void;
  disabled?: boolean;
  /** Why it can't be changed: it dims, is read with the amount, and a tap says it. */
  disabledReason?: string;
  isPurchased?: boolean;
  /** Inline override on top of the stylesheet's already theme-reactive colors. */
  themeColors?: RowThemeColors | null;
}

export const QuantityBadge: React.FC<QuantityBadgeProps> = ({
  quantity,
  quantityInput,
  notation,
  unit,
  onPress,
  disabled = false,
  disabledReason,
  isPurchased = false,
  themeColors,
  testID,
}) => {
  const { t } = useTranslation('shoppingList');
  const formattedQuantity = formatQuantityForDisplay(quantity, {
    quantityInput,
    notation,
  });
  const accessibilityText = formatQuantityWithUnit(
    quantity,
    { symbol: unit },
    {
      quantityInput,
      notation,
    },
  );

  // A bought line's amount is settled, whatever else holds.
  const refusal = isPurchased ? undefined : disabledReason;
  const takesNoTap = !refusal && (disabled || isPurchased);
  const isDisabled = takesNoTap || !!refusal;

  const variantStyles = styles.useVariants({
    inline: true,
    disabled: isDisabled,
    purchased: isPurchased,
  });

  // The shopping list passes these through context to share one theme read.
  const containerOverride = themeColors
    ? { backgroundColor: themeColors.surfaceVariant }
    : null;
  const quantityOverride = themeColors
    ? {
        color: isDisabled ? themeColors.textSecondary : themeColors.textPrimary,
      }
    : null;
  const unitOverride = themeColors
    ? { color: themeColors.textSecondary }
    : null;

  return (
    <GesturePressable
      testID={testID}
      onPress={refusal ? () => toastService.info(refusal) : onPress}
      // Pressable writes any non-null `disabled` over the state's own.
      disabled={takesNoTap || undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabelOf(
        t('quantityBadge.a11yLabel', { quantity: accessibilityText }),
        refusal,
      )}
      accessibilityHint={isDisabled ? undefined : t('quantityBadge.a11yHint')}
      accessibilityState={{ disabled: isDisabled }}
      style={variantStyles.target}
    >
      <View style={[variantStyles.container, containerOverride]}>
        <Text
          role="label"
          align="center"
          style={[variantStyles.quantityText, quantityOverride]}
        >
          {formattedQuantity}
        </Text>
        {!!unit && (
          <Text
            role="label"
            align="center"
            // One line, so `maxWidth` bounds the badge's HEIGHT and not only its
            // width: a long unit at the font-scale ceiling would otherwise wrap
            // inside the row-direction box and grow the row with it.
            numberOfLines={1}
            style={[variantStyles.unitText, unitOverride]}
          >
            {unit}
          </Text>
        )}
      </View>
    </GesturePressable>
  );
};

const styles = StyleSheet.create(theme => ({
  // A whole target at the floor, the chip drawn at its own size at its end:
  // the row's trailing slot is only as tall as what it holds.
  target: {
    minWidth: theme.sizes.touchTarget.min,
    minHeight: theme.sizes.touchTarget.min,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  container: {
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing['2xs'],
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    minWidth: 40,
    // A unit never stacks under its quantity: the badge's height would then
    // depend on how the unit is spelled, and the row's with it.
    maxWidth: 120,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surfaceVariant,
    // Keeps the text inside this pill, as `rowSurface` does its slots.
    isolation: 'isolate',
    variants: {
      inline: {
        true: { flexDirection: 'row', gap: theme.spacing['2xs'] },
        false: {},
      },
      purchased: {
        true: {},
        false: {},
      },
    },
  },
  quantityText: {
    color: theme.colors.textPrimary,
    variants: {
      // A solid colour, not opacity: dimming took the text to 3.20:1. Secondary
      // holds AA on `surfaceVariant` in both themes; tertiary is 4.16:1 in dark.
      disabled: {
        true: { color: theme.colors.textSecondary },
        false: {},
      },
      purchased: {
        true: { textDecorationLine: 'line-through' },
        false: {},
      },
    },
  },
  unitText: {
    color: theme.colors.textSecondary,
    variants: {
      inline: {
        true: { lineHeight: 16 },
        false: {},
      },
      purchased: {
        true: { textDecorationLine: 'line-through' },
        false: {},
      },
    },
  },
}));
