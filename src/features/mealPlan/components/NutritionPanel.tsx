import React from 'react';
import {
  NutritionFigures,
  type NutritionFiguresProps,
} from './NutritionFigures';
import { NutritionHeading } from './NutritionHeading';
import { NutritionFiguresSkeleton } from './skeletons/MealPlanSkeleton';
import { Card } from '#components/atoms/Card';
import { Text } from '#components/atoms/Text';
import type { NutritionSummary } from '#entities/mealPlan/domain/planFigures';

interface NutritionPanelProps
  extends Omit<NutritionFiguresProps, 'nutritionSummary' | 'onPanel'> {
  /** Null until the server has answered. */
  nutritionSummary: NutritionSummary | null;
  /** Why there are no figures; absent while they are on their way. */
  unread?: string;
  /** Folds it to one line over the meals. */
  onFold: () => void;
}

/** All of the nutrition on one panel, standing open beside the day's meals. */
export const NutritionPanel: React.FC<NutritionPanelProps> = ({
  nutritionSummary,
  unread,
  goals,
  goalProgress,
  day,
  onSetGoals,
  onFold,
}) => {
  const placeholder = unread ? (
    <Text role="caption" tone="secondary">
      {unread}
    </Text>
  ) : (
    <NutritionFiguresSkeleton />
  );
  return (
    <>
      <NutritionHeading expanded opensBeside onPress={onFold} pulled />
      <Card radius="xl">
        {nutritionSummary ? (
          <NutritionFigures
            nutritionSummary={nutritionSummary}
            goals={goals}
            goalProgress={goalProgress}
            day={day}
            onSetGoals={onSetGoals}
            onPanel
          />
        ) : (
          placeholder
        )}
      </Card>
    </>
  );
};

NutritionPanel.displayName = 'NutritionPanel';
