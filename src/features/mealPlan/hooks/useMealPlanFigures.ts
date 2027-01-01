import { skipToken, useQuery } from '@apollo/client/react';
import { useAccount } from '#entities/account/accountData';
import type { DietaryProfile } from '#entities/account/domain/account';
import { moneyOf } from '#entities/currency/moneyData';
import {
  goalProgressOf,
  planNutritionOf,
  type MealIntake,
  type NutritionGoals,
  type ServingNutrition,
} from '#entities/mealPlan/domain/planFigures';
import {
  useHeldMealPlan,
  usePlannedMeals,
} from '#entities/mealPlan/mealPlanData';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useDataState } from '#hooks/app/useDataState';
import { useRemainingPages } from '#hooks/utils/useRemainingPages';
import { MEALS_PAGE_SIZE } from '#features/mealPlan/utils/mealPlanPaging';
import {
  usePlanServerChange,
  useServerHoldsPlan,
} from '#features/mealPlan/offline/planServerCopy';
import { MealPlanFiguresDocument } from './useMealPlanFigures.generated';
import type { RefreshOutcome } from '#utils/refreshOutcome';

/** The goals of the profile a plan tracks, where that is the person's own. */
const trackedGoals = (
  trackedProfileId: string | null | undefined,
  profile: DietaryProfile | null | undefined,
): NutritionGoals | null =>
  profile && profile.id === trackedProfileId
    ? {
        calories: profile.calorieTarget,
        protein: profile.proteinTarget,
        carbs: profile.carbsTarget,
        fat: profile.fatTarget,
      }
    : null;

/**
 * What the server computes over a plan (each meal's nutrition, the spend, the
 * lists it generated and which meals drew from the pantry), and what the held
 * meals and goals make of it. Asked again each time the server changes the
 * plan, and with every resync; not before the server holds the plan.
 */
export function useMealPlanFigures(planId: string | null) {
  const { plan } = useHeldMealPlan(planId);
  const meals = usePlannedMeals(planId);
  const { account } = useAccount();
  const held = useServerHoldsPlan(planId);
  const asked = !!planId && held;
  const result = useQuery(
    MealPlanFiguresDocument,
    asked
      ? { variables: { id: planId, mealsFirst: MEALS_PAGE_SIZE } }
      : skipToken,
  );
  useApolloErrorLogger(MealPlanFiguresDocument, result.error);

  const { loading, refetch } = result;
  // From none held, the query starts by itself.
  usePlanServerChange(planId, () => {
    void refetch();
  });

  const figures = result.data?.mealPlan ?? null;
  // A full month holds more meals than a page.
  useRemainingPages(result, figures?.mealPlanItemsConnection.pageInfo);

  const mealFigures = new Map(
    figures?.mealPlanItemsConnection.edges.map(({ node }) => [node.id, node]),
  );
  /** One serving of a meal; null when the server has not answered for it. */
  const servingNutrition = (mealId: string): ServingNutrition | null => {
    const nutrition = mealFigures.get(mealId)?.nutrition;
    return nutrition
      ? {
          calories: nutrition.calories,
          protein: nutrition.proteinGrams,
          carbs: nutrition.carbsGrams,
          fat: nutrition.fatGrams,
        }
      : null;
  };
  const intake: MealIntake[] = meals.map(({ id, plannedOn, mealType }) => ({
    plannedOn,
    mealType,
    serving: servingNutrition(id),
  }));
  const goals = trackedGoals(plan?.dietaryProfileId, account?.dietaryProfile);
  const state = useDataState({
    loading: loading && !result.data,
    error: result.error,
    hasResult: !!figures,
    isEmpty: false,
    skipped: !asked,
  });

  return {
    nutritionSummary: figures ? planNutritionOf(intake) : null,
    /** Null where the plan tracks no goals, or someone else's. */
    goals,
    /** Null where no goal is set. */
    goalProgress: goals && goalProgressOf(intake, goals),
    actualCost: figures?.actualCost ? moneyOf(figures.actualCost) : null,
    generatedListIds:
      figures?.generatedShoppingListsConnection.edges.map(
        ({ node }) => node.id,
      ) ?? [],
    drewFromPantry: (mealId: string): boolean =>
      !!mealFigures.get(mealId)?.usedPantryItems.length,
    servingNutrition,
    state,
    refetch: async (): Promise<RefreshOutcome | null> =>
      asked ? refetch() : null,
  };
}

export type MealPlanFigures = ReturnType<typeof useMealPlanFigures>;
