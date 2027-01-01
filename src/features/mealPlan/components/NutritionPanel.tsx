import React from 'react';
import { useTranslation } from '#i18n';
import {
  NutritionFigures,
  type NutritionFiguresProps,
} from './NutritionFigures';
import { Card } from '#components/atoms/Card';
import { Text } from '#components/atoms/Text';
import type { NutritionSummary } from '#entities/mealPlan/domain/planFigures';

interface NutritionPanelProps
  extends Omit<NutritionFiguresProps, 'nutritionSummary' | 'onPanel'> {
  /** Null offline before the server answered: the panel says it shows once online. */
  nutritionSummary: NutritionSummary | null;
}

/** All of the nutrition on one panel, standing open beside the day's meals. */
export const NutritionPanel: React.FC<NutritionPanelProps> = ({
  nutritionSummary,
  nutritionGoalProgress,
  day,
  onSetGoals,
}) => {
  const { t } = useTranslation('mealPlan');
  return (
    <>
      <Text role="bodyStrong" accessibilityRole="header">
        {t('nutritionSummary.title')}
      </Text>
      <Card radius="xl">
        {nutritionSummary ? (
          <NutritionFigures
            nutritionSummary={nutritionSummary}
            nutritionGoalProgress={nutritionGoalProgress}
            day={day}
            onSetGoals={onSetGoals}
            onPanel
          />
        ) : (
          <Text role="caption" tone="secondary">
            {t('mealPlanMain.nutritionNotHeld')}
          </Text>
        )}
      </Card>
    </>
  );
};

NutritionPanel.displayName = 'NutritionPanel';
