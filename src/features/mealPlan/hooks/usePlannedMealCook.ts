import { useState } from 'react';
import { emitTutorialEvent } from '#domain/tutorialEvents';
import type { MealPlan, PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { plannedServings } from '#features/mealPlan/domain/plannedServings';
import { countCook, type CookStart } from '#features/recipes/hooks/countCook';
import type { CookPantry } from '#features/recipes/types';
import { useCanEditPlan } from './useCanEditPlan';
import { useMealPlanItemActions } from './useMealPlanItemActions';
import { usePlanPantry } from './usePlanPantry';
import { usePlannedRecipes } from './usePlannedRecipe';

/** The planned meal a cook completes. */
export interface PlannedCook {
  id: string;
  recipeId: string;
  recipeName: string;
  defaultServings: number;
  startedFrom: CookStart;
  pantry: CookPantry;
}

interface UsePlannedMealCookOptions<Meal extends PlannedMeal> {
  /** The meals whose rows can be ticked. */
  meals: readonly Meal[];
  /** The plan one of them is on; null while it is not held. */
  planOf: (meal: Meal) => MealPlan | null;
  /** Reads the plans again. */
  refetch: () => unknown;
  /** The screen whose rows are ticked. */
  startedFrom: CookStart;
}

/**
 * Ticking a planned meal, wherever its row shows: a recipe meal opens its cook,
 * any other is completed or reopened at once. `cook` is what `PlannedMealCook`
 * renders; `toggleOn` gives the tick of a plan's meals, absent for a person who
 * may not edit it.
 */
export function usePlannedMealCook<Meal extends PlannedMeal>({
  meals,
  planOf,
  refetch,
  startedFrom,
}: UsePlannedMealCookOptions<Meal>) {
  const { toggleCompleted } = useMealPlanItemActions();
  const canEdit = useCanEditPlan();
  // The meal being cooked, kept while its sheet animates out.
  const [cooking, setCooking] = useState<{
    meal: Omit<PlannedCook, 'pantry'>;
    homeId: string | null;
  } | null>(null);
  const pantry = usePlanPantry(cooking?.homeId ?? null);
  const meal: PlannedCook | null = cooking && { ...cooking.meal, pantry };
  const [visible, setVisible] = useState(false);
  const recipeIds = meals.flatMap(({ recipe }) => (recipe ? [recipe.id] : []));
  const cards = usePlannedRecipes(recipeIds);

  const toggle = (id: string, isCompleted: boolean, hasRecipe: boolean) => {
    const item = meals.find(planned => planned.id === id);
    const plan = item ? planOf(item) : null;
    if (!item || !plan) return;

    // A recipe meal is cooked as it is completed, once: a meal a cook already
    // completed is checked again with nothing more cooked or deducted.
    if (!isCompleted && hasRecipe && item.recipe && !item.cookingLogId) {
      const recipeId = item.recipe.id;
      const card = cards.find(held => held?.id === recipeId);
      setCooking({
        meal: {
          id: item.id,
          recipeId,
          recipeName: card?.name ?? item.customMealName ?? '',
          defaultServings: plannedServings(item, plan),
          startedFrom,
        },
        homeId: plan.homeId,
      });
      setVisible(true);
      return;
    }

    // Unchecking, a custom meal, or a meal already cooked
    void toggleCompleted(id);
  };

  // Without the reviewed cook, completing the meal lets the API deduct its
  // recipe's ingredients when shouldDeductFromPantry is set.
  const onComplete = (input: {
    servings: number;
    shouldDeductFromPantry: boolean;
    notes?: string;
  }) => {
    if (!meal || !visible) return;
    void toggleCompleted(meal.id, input).then(completion => {
      if (!completion) return;
      emitTutorialEvent('recipe.cooked');
      // The meal's answer states nothing of what its cook took.
      countCook(meal.recipeId, {
        pantry_id: meal.pantry.pantryId,
        started_from: meal.startedFrom,
        state: completion.queued ? 'queued' : 'recorded',
      });
    });
  };

  return {
    toggleOn: (plan: MealPlan | null) =>
      plan && canEdit(plan) ? toggle : undefined,
    cook: {
      meal,
      visible,
      onClose: () => setVisible(false),
      onComplete,
      onMealChanged: () => {
        void refetch();
      },
    },
  };
}

export type PlannedMealCooking = ReturnType<typeof usePlannedMealCook>['cook'];
