import type { ApolloClient } from '@apollo/client';
import { useStore } from '#store';
import { addDaysToKey, todayKey } from '#utils/dateUtils';
import {
  heldPlanMeals,
  settledMealPlans,
} from '#features/mealPlan/offline/useRowMealPlans';
import type { MealPlanRow } from '#entities/mealPlan/mealPlanRows.generated';
import { resolveCurrentMealPlan } from '#features/mealPlan/utils/mealPlanFilters';
import { warmRecipe } from '#features/recipes/hooks/useRecipeData';

/** How far ahead a planned recipe is worth holding, and how many a warm costs. */
const PLANNED_DAYS = 7;
const MAX_PLANNED_RECIPES = 14;

/** The recipes the plan covering today and the next to start hold for the coming days, soonest first. */
function plannedRecipeIds(plans: MealPlanRow[], today: string): string[] {
  const current = resolveCurrentMealPlan(plans, today);
  const next = resolveCurrentMealPlan(
    plans.filter(plan => plan.startDate > today),
    today,
  );
  const lastDay = addDaysToKey(today, PLANNED_DAYS);
  const coming = [current, next]
    .flatMap(plan => (plan ? heldPlanMeals(plan.id) : []))
    .filter(meal => meal.date >= today && meal.date < lastDay)
    .sort((a, b) => a.date.localeCompare(b.date));
  return [...new Set(coming.flatMap(meal => meal.recipe?.id ?? []))];
}

/**
 * The recipes the coming week's meals name, once the feed has brought the
 * plans. They go one at a time, so a week of them never crowds out what is on
 * screen.
 */
export async function warmPlannedMeals(client: ApolloClient): Promise<void> {
  const plans = await settledMealPlans();
  const owner = useStore.getState().user?.id;
  const recipeIds = plannedRecipeIds(plans, todayKey());
  for (const id of recipeIds.slice(0, MAX_PLANNED_RECIPES)) {
    if (useStore.getState().user?.id !== owner) return;
    await warmRecipe(client, id);
  }
}
