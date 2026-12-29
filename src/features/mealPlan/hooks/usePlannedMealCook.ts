import { useState } from 'react';
import { emitTutorialEvent } from '#domain/tutorialEvents';
import type { MealPlan, PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { plannedServings } from '#features/mealPlan/domain/plannedServings';
import { countCook, type CookStart } from '#features/recipes/hooks/countCook';
import type { CookPantry } from '#features/recipes/types';
import { useMealPlanItemActions } from './useMealPlanItemActions';
import { useMealPlanPermissions } from './useMealPlanPermissions';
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

interface UsePlannedMealCookOptions {
  mealPlan: MealPlan | null;
  /** The plan's meals whose rows can be ticked. */
  meals: readonly PlannedMeal[];
  /** Reads the plan again. */
  refetch: () => unknown;
  /** The screen whose rows are ticked. */
  startedFrom: CookStart;
}

/**
 * Ticking a planned meal, wherever its row shows: a recipe meal opens its cook,
 * any other is completed or reopened at once. `cook` is what `PlannedMealCook`
 * renders; `toggle` is absent for a person who may not edit the plan.
 */
export function usePlannedMealCook({
  mealPlan,
  meals,
  refetch,
  startedFrom,
}: UsePlannedMealCookOptions) {
  const { toggleCompleted } = useMealPlanItemActions();
  const { canEdit } = useMealPlanPermissions(mealPlan);
  const pantry = usePlanPantry(mealPlan?.homeId ?? null);
  // The meal being cooked, kept while its sheet animates out.
  const [meal, setMeal] = useState<PlannedCook | null>(null);
  const [visible, setVisible] = useState(false);
  const recipeIds = meals.flatMap(({ recipe }) => (recipe ? [recipe.id] : []));
  const cards = usePlannedRecipes(recipeIds);

  const toggle = (id: string, isCompleted: boolean, hasRecipe: boolean) => {
    const item = meals.find(planned => planned.id === id);
    if (!item || !mealPlan) return;

    // A recipe meal is cooked as it is completed, once: a meal a cook already
    // completed is checked again with nothing more cooked or deducted.
    if (!isCompleted && hasRecipe && item.recipe && !item.cookingLogId) {
      const recipeId = item.recipe.id;
      const card = cards.find(held => held?.id === recipeId);
      setMeal({
        id: item.id,
        recipeId,
        recipeName: card?.name ?? item.customMealName ?? '',
        defaultServings: plannedServings(item, mealPlan),
        startedFrom,
        pantry,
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
    toggle: canEdit ? toggle : undefined,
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
