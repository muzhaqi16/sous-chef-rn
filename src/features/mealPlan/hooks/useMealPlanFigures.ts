import { useEffect } from 'react';
import { skipToken, useApolloClient, useQuery } from '@apollo/client/react';
import { useNutritionTargetsChange } from '#entities/account/accountData';
import { moneyOf } from '#entities/currency/moneyData';
import type {
  GoalProgress,
  NutritionGoals,
  NutritionSummary,
  ServingNutrition,
} from '#entities/mealPlan/domain/planFigures';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useDataState } from '#hooks/app/useDataState';
import { fetchPage } from '#hooks/utils/fetchPage';
import { errorService } from '#services/errorService';
import { isApiUnavailable } from '#store/networkAccessors';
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
 * each time the server changes the plan or the person's nutrition targets, and
 * not before the server holds the plan.
 */
export function useMealPlanFigures(planId: string | null) {
  const client = useApolloClient();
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

  const { loading, observable, refetch } = result;
  // From none held, the query starts by itself.
  usePlanServerChange(planId, () => {
    void refetch();
  });
  useNutritionTargetsChange(() => {
    if (asked) void refetch();
  });

  const figures = result.data?.mealPlan ?? null;
  const { hasNextPage = false, endCursor = null } =
    figures?.mealPlanItemsConnection.pageInfo ?? {};
  // A full month holds more meals than a page. `loading` re-runs this after
  // each read of the first page, so a page asked before a change is asked again.
  useEffect(() => {
    if (loading || !hasNextPage || !endCursor) return;
    fetchPage(client, observable, { after: endCursor }).catch(
      (error: unknown) => {
        if (isApiUnavailable()) return;
        errorService.reportError(error, { operation: 'MealPlanFigures.page' });
      },
    );
  }, [client, observable, loading, hasNextPage, endCursor]);

  const mealFigures = (mealId: string) =>
    figures?.mealPlanItemsConnection.edges.find(
      ({ node }) => node.id === mealId,
    )?.node;
  const state = useDataState({
    loading: loading && !result.data,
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
      !!mealFigures(mealId)?.usedPantryItems.length,
    /** One serving of a meal; null when the server has not answered for it. */
    servingNutrition: (mealId: string): ServingNutrition | null => {
      const nutrition = mealFigures(mealId)?.nutrition;
      return nutrition
        ? {
            calories: nutrition.calories,
            protein: nutrition.proteinGrams,
            carbs: nutrition.carbsGrams,
            fat: nutrition.fatGrams,
          }
        : null;
    },
    state,
    refetch: async (): Promise<RefreshOutcome | null> =>
      asked ? refetch() : null,
  };
}

export type MealPlanFigures = ReturnType<typeof useMealPlanFigures>;
