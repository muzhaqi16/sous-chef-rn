import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import type { CardContentProps } from './types';
import { Text } from '#components/atoms/Text';
import { rowType } from '#theme/foundations/type';
import { useTextEnlarged } from '#hooks/ui/useTextEnlarged';

/**
 * Content slot component for BaseItemCard
 * Renders title and optional subtitle
 */
export const CardContent: React.FC<CardContentProps> = ({
  title,
  subtitle,
  isPurchased = false,
}) => {
  const variantStyles = styles.useVariants({ purchased: isPurchased });
  // Enlarged text takes a second line before it truncates a name.
  const lines = useTextEnlarged() ? 2 : 1;

  return (
    <View style={variantStyles.container}>
      <Text
        role={rowType.title}
        style={[
          variantStyles.title,
          isPurchased && variantStyles.purchasedTitle,
        ]}
        numberOfLines={lines}
      >
        {title}
      </Text>
      {!!subtitle &&
        (typeof subtitle === 'string' ? (
          <Text role={rowType.subtitle} tone="secondary" numberOfLines={lines}>
            {subtitle}
          </Text>
        ) : (
          subtitle
        ))}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  // Centred in the row, as `CardRightSlot` is: a one-line row would otherwise
  // sit at the top of its height with an empty band below it.
  container: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    marginBottom: theme.layout.rowTextGap,
    color: theme.colors.textPrimary,
    variants: {
      purchased: {
        true: {
          color: theme.colors.textTertiary,
        },
        false: {
          color: theme.colors.textPrimary,
        },
      },
    },
  },
  purchasedTitle: {
    textDecorationLine: 'line-through',
  },
}));
