import React from 'react';
import { NutritionSummaryCard } from '#features/mealPlan/components/NutritionSummaryCard';
import { PlanDinnersCard } from '#features/mealPlan/components/PlanDinnersCard';
import type { MealPlanFigures } from '#features/mealPlan/hooks/useMealPlanFigures';
import { useUsesWithoutAccount } from '#store/useAppStore';

interface PlanOverviewProps {
  figures: MealPlanFigures;
  /** The one day in view; absent where several are, and the plan's average leads. */
  day?: React.ComponentProps<typeof NutritionSummaryCard>['day'];
  /** Plans the week in view; absent unless it is offered. */
  onPlanDinners: (() => void) | undefined;
  /** Absent where the goals the plan tracks are not the person's to set. */
  onSetGoals: (() => void) | undefined;
}

/** What leads the plan's meals: the week planner's offer and the nutrition. */
export const PlanOverview: React.FC<PlanOverviewProps> = ({
  figures,
  day,
  onPlanDinners,
  onSetGoals,
}) => {
  const withoutAccount = useUsesWithoutAccount();
  return (
    <>
      {onPlanDinners ? <PlanDinnersCard onPress={onPlanDinners} /> : null}
      {figures.nutritionSummary ||
      (figures.state === 'offline' && !withoutAccount) ? (
        <NutritionSummaryCard
          nutritionSummary={figures.nutritionSummary}
          day={day}
          nutritionGoalProgress={figures.nutritionGoalProgress}
          onSetGoals={onSetGoals}
        />
      ) : null}
    </>
  );
};
