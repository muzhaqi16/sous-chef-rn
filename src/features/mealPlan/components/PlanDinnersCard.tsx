import React from 'react';
import { RowCard } from '#components/atoms/RowCard';
import { ListItem } from '#components/molecules/ListItem';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { useTranslation } from '#i18n';

/** The way into the week planner, shown while `useWeekPlannerOffer` offers it. */
export const PlanDinnersCard: React.FC<{ onPress: () => void }> = ({
  onPress,
}) => {
  const { t } = useTranslation('mealPlan');
  return (
    <RowCard testID={mealPlanTestIDs.planDinners}>
      <ListItem
        title={t('weekPlanner.title')}
        subtitle={t('weekPlanner.offer')}
        leftIcon="restaurant-outline"
        onPress={onPress}
        accessibilityHint=""
      />
    </RowCard>
  );
};
