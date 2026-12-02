import React from 'react';
import { IconButton } from '#components/atoms/IconButton';

interface QuickAddButtonProps {
  onPress: () => void;
  accessibilityLabel: string;
  /** A spinner in place of the +, while the add runs; the button waits. */
  loading?: boolean;
  testID?: string;
}

/**
 * A row's trailing +: adds the row's subject without opening it. Its fill takes
 * the row's inset, the target reaching past it.
 */
export const QuickAddButton: React.FC<QuickAddButtonProps> = ({
  onPress,
  accessibilityLabel,
  loading,
  testID,
}) => (
  <IconButton
    name="add"
    size="sm"
    tone="primary"
    onPress={onPress}
    accessibilityLabel={accessibilityLabel}
    accessibilityRole="button"
    loading={loading}
    testID={testID}
    filled={{ size: 'md', tone: 'primaryLight' }}
    pulled
  />
);
