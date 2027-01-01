import React from 'react';
import { View } from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { dayPaneStyles } from '#features/mealPlan/components/dayPaneStyles';
import { useTranslation } from '#i18n';

interface EmptyMealPlaceProps {
  /** The meal it holds the place of, such as "Dinner". */
  label: string;
  /** Absent where the reader can't change the plan; it then says it is empty. */
  onAdd?: () => void;
}

/** Where a meal goes in a day that has none for it yet: a press adds one. */
export const EmptyMealPlace: React.FC<EmptyMealPlaceProps> = ({
  label,
  onAdd,
}) => {
  const { t } = useTranslation('mealPlan');
  if (!onAdd) {
    return (
      <View style={dayPaneStyles.place}>
        <Text role="caption" tone="secondary">
          {t('emptyDay.title')}
        </Text>
      </View>
    );
  }
  return (
    <AppPressable onPress={onAdd} style={dayPaneStyles.place}>
      <Icon name="add" size="sm" tone="primary" />
      <Text role="caption" tone="secondary">
        {t('labels.addNamed', { name: label })}
      </Text>
    </AppPressable>
  );
};
