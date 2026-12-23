import React from 'react';
import { useTranslation } from '#i18n';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { EmptyState } from '#components/molecules/EmptyState';
import type { EmptyStateProps } from '#components/molecules/EmptyState';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';

type EmptyStateAction = NonNullable<EmptyStateProps['secondaryAction']>;

interface MealPlanEmptyStateProps {
  onCreatePlan: () => void;
  onCreateFromTemplate: () => void;
  /** Leads the state when the week planner is offered. */
  onPlanDinners?: () => void;
  /** Measures whichever button leads. */
  measureMain?: NonNullable<EmptyStateProps['action']>['measure'];
}

export const MealPlanEmptyState: React.FC<MealPlanEmptyStateProps> = ({
  onCreatePlan,
  onCreateFromTemplate,
  onPlanDinners,
  measureMain,
}) => {
  const { t } = useTranslation('mealPlan');
  const withoutAccount = useUsesWithoutAccount();
  const create: EmptyStateAction = {
    label: t('mealPlanEmpty.createFirst'),
    onPress: onCreatePlan,
    icon: 'add',
  };
  const fromTemplate: EmptyStateAction = {
    label: t('mealPlanEmpty.createFromTemplate'),
    onPress: onCreateFromTemplate,
    icon: 'document-text-outline',
  };

  return (
    <EmptyState
      icon="calendar-outline"
      iconSize="2xl"
      title={t('mealPlanEmpty.title')}
      description={t(
        withoutAccount
          ? 'mealPlanEmpty.subtitleWithoutAccount'
          : 'mealPlanEmpty.subtitle',
      )}
      {...(onPlanDinners
        ? {
            action: {
              label: t('weekPlanner.title'),
              onPress: onPlanDinners,
              icon: 'restaurant-outline',
              measure: measureMain,
              testID: mealPlanTestIDs.planDinners,
            },
            secondaryAction: create,
            tertiaryAction: fromTemplate,
          }
        : {
            action: { ...create, measure: measureMain },
            secondaryAction: fromTemplate,
          })}
    />
  );
};
