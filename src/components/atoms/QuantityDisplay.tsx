import React from 'react';
import type { TextStyle, StyleProp } from 'react-native';
import { Text } from '#components/atoms/Text';
import {
  formatQuantityForDisplay,
  resolveQuantityNotation,
  unitLabel,
  type UnitLabelSource,
} from '#utils/formatQuantity';

interface QuantityDisplayProps {
  quantity: number | null | undefined;
  quantityInput?: string | null;
  unit?: UnitLabelSource | null;
  isDisplayedAsFraction?: boolean | null;
  style?: StyleProp<TextStyle>;
  showUnit?: boolean;
}

/**
 * Renders a quantity through `formatQuantityForDisplay`, in the notation
 * {@link resolveQuantityNotation} picks from its unit.
 */
export const QuantityDisplay: React.FC<QuantityDisplayProps> = ({
  quantity,
  quantityInput,
  unit,
  isDisplayedAsFraction,
  style,
  showUnit = true,
}) => {
  const notation = resolveQuantityNotation(isDisplayedAsFraction);
  const text = formatQuantityForDisplay(quantity, { quantityInput, notation });

  if (!text) return <Text style={style}>-</Text>;
  const label = showUnit ? unitLabel(unit, { quantity, notation }) : '';

  return (
    <Text style={style}>
      {text}
      {label ? ` ${label}` : ''}
    </Text>
  );
};
