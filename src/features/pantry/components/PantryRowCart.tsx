import React from 'react';
import { View } from 'react-native';
import { IconButton } from '#components/atoms/IconButton';
import type { TargetRect } from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import { useMeasuredRect } from '#hooks/ui/useMeasuredRect';
import { useTranslation } from '#i18n';

interface PantryRowCartProps {
  onPress: () => void;
  /** Why the list worked in takes no food from here. */
  disabledReason?: string;
  /** Where it is, for a tour that points at it. */
  onMeasure?: (rect: TargetRect) => void;
}

/** Adds a row's food to a shopping list, after its amount. */
export const PantryRowCart: React.FC<PantryRowCartProps> = ({
  onPress,
  disabledReason,
  onMeasure,
}) => {
  const { t } = useTranslation('pantry');
  const { ref, measure } = useMeasuredRect(onMeasure);

  return (
    <View ref={ref} collapsable={false} onLayout={measure}>
      <IconButton
        name="cart-outline"
        size="sm"
        tone="primary"
        onPress={onPress}
        disabledReason={disabledReason}
        accessibilityLabel={t('labels.addToShoppingList')}
        pulled
      />
    </View>
  );
};
