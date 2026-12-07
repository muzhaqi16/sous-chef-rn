import { skipToken, useQuery } from '@apollo/client/react';
import type { Money } from '#domain/money';
import type {
  GoalProgress,
  NutritionGoals,
  NutritionSummary,
} from '#entities/mealPlan/domain/planFigures';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useDataState } from '#hooks/data/useDataState';
import { MEALS_PAGE_SIZE } from '#features/mealPlan/utils/mealPlanPaging';
import {
  usePlanServerChange,
  useServerHoldsPlan,
} from '#features/mealPlan/offline/planServerCopy';
import { MealPlanFiguresDocument } from './useMealPlanFigures.generated';

const summaryOf = (summary: NutritionSummary): NutritionSummary => ({
  totalCalories: summary.totalCalories,
  avgDailyCalories: summary.avgDailyCalories,
  avgDailyProtein: summary.avgDailyProtein,
  avgDailyCarbs: summary.avgDailyCarbs,
  avgDailyFat: summary.avgDailyFat,
  totalMeals: summary.totalMeals,
  mealsWithNutrition: summary.mealsWithNutrition,
  coveragePercentage: summary.coveragePercentage,
});

const progressOf = (progress: GoalProgress | null): GoalProgress | null =>
  progress && {
    target: progress.target,
    current: progress.current,
    percentage: progress.percentage,
    status: progress.status,
  };

const goalProgressOf = (goals: NutritionGoals | null): NutritionGoals | null =>
  goals && {
    overallScore: goals.overallScore,
    caloriesProgress: progressOf(goals.caloriesProgress),
    proteinProgress: progressOf(goals.proteinProgress),
    carbsProgress: progressOf(goals.carbsProgress),
    fatProgress: progressOf(goals.fatProgress),
  };

const moneyOf = (cost: Money | null): Money | null =>
  cost && { amount: cost.amount, currencyCode: cost.currencyCode };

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
    actualCost: moneyOf(figures?.actualCost ?? null),
    generatedListIds:
      figures?.generatedShoppingListsConnection.edges.map(
        ({ node }) => node.id,
      ) ?? [],
    drewFromPantry: (mealId: string): boolean =>
      !!figures?.mealPlanItemsConnection.edges.find(
        ({ node }) => node.id === mealId,
      )?.node.usedPantryItems.length,
    state,
    refetch: async () => {
      if (asked) await refetch();
    },
  };
}

export type MealPlanFigures = ReturnType<typeof useMealPlanFigures>;
