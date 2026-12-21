import { skipToken, useQuery } from '@apollo/client/react';
import { moneyOf } from '#entities/currency/moneyData';
import type {
  GoalProgress,
  NutritionGoals,
  NutritionSummary,
} from '#entities/mealPlan/domain/planFigures';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useDataState } from '#hooks/app/useDataState';
import { MEALS_PAGE_SIZE } from '#features/mealPlan/utils/mealPlanPaging';
import {
  usePlanServerChange,
  useServerHoldsPlan,
} from '#features/mealPlan/offline/planServerCopy';
import {
  MealPlanFiguresDocument,
  type MealPlanFiguresQuery,
} from './useMealPlanFigures.generated';
import type { RefreshOutcome } from '#utils/refreshOutcome';

type Figures = NonNullable<MealPlanFiguresQuery['mealPlan']>;
type GoalsRead = NonNullable<Figures['nutritionGoalProgress']>;

const summaryOf = (summary: Figures['nutritionSummary']): NutritionSummary => ({
  totalCalories: summary.totalCalories,
  avgDailyCalories: summary.avgDailyCalories,
  avgDailyProtein: summary.avgDailyProteinGrams,
  avgDailyCarbs: summary.avgDailyCarbsGrams,
  avgDailyFat: summary.avgDailyFatGrams,
  totalMeals: summary.totalMeals,
  mealsWithNutrition: summary.mealsWithNutrition,
  coveragePercentage: summary.mealsWithNutritionPercent,
});

const caloriesProgressOf = (
  progress: GoalsRead['caloriesProgress'],
): GoalProgress | null =>
  progress && {
    target: progress.calorieTarget,
    current: progress.currentCalories,
    percentage: progress.percent,
    status: progress.status,
  };

const gramsProgressOf = (
  progress: GoalsRead['proteinProgress'],
): GoalProgress | null =>
  progress && {
    target: progress.targetGrams,
    current: progress.currentGrams,
    percentage: progress.percent,
    status: progress.status,
  };

const goalProgressOf = (goals: GoalsRead | null): NutritionGoals | null =>
  goals && {
    overallScore: goals.overallScore,
    caloriesProgress: caloriesProgressOf(goals.caloriesProgress),
    proteinProgress: gramsProgressOf(goals.proteinProgress),
    carbsProgress: gramsProgressOf(goals.carbsProgress),
    fatProgress: gramsProgressOf(goals.fatProgress),
  };

/**
 * What the server computes over a plan: its nutrition, goal progress, spend,
 * the lists it generated and which meals drew from the pantry. Asked again
 * each time the server changes the plan, and not before the server holds it.
 */
export function useMealPlanFigures(planId: string | null) {
  const held = useServerHoldsPlan(planId);
  const asked = !!planId && held;
  const result = useQuery(
    MealPlanFiguresDocument,
    asked
      ? {
          variables: { id: planId, mealsFirst: MEALS_PAGE_SIZE },
          refetchOn: false,
        }
      : skipToken,
  );
  useApolloErrorLogger(MealPlanFiguresDocument, result.error);

  const { refetch } = result;
  // From none held, the query starts by itself.
  usePlanServerChange(planId, () => {
    void refetch();
  });

  const figures = result.data?.mealPlan ?? null;
  const state = useDataState({
    loading: result.loading && !result.data,
    error: result.error,
    hasResult: !!figures,
    isEmpty: false,
    skipped: !asked,
  });

  return {
    nutritionSummary: figures ? summaryOf(figures.nutritionSummary) : null,
    nutritionGoalProgress: goalProgressOf(
      figures?.nutritionGoalProgress ?? null,
    ),
    actualCost: figures?.actualCost ? moneyOf(figures.actualCost) : null,
    generatedListIds:
      figures?.generatedShoppingListsConnection.edges.map(
        ({ node }) => node.id,
      ) ?? [],
    drewFromPantry: (mealId: string): boolean =>
      !!figures?.mealPlanItemsConnection.edges.find(
        ({ node }) => node.id === mealId,
      )?.node.usedPantryItems.length,
    state,
    refetch: async (): Promise<RefreshOutcome | null> =>
      asked ? refetch() : null,
  };
}

export type MealPlanFigures = ReturnType<typeof useMealPlanFigures>;
