import { useState } from 'react';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import type { MealPlanSheet } from '#features/mealPlan/components/MealPlanSheets';
import type { PlannedCook } from '#features/mealPlan/components/PlannedMealCook';
import { useMealPlanItemActions } from '#features/mealPlan/hooks/useMealPlanItemActions';
import { plannedServings } from '#features/mealPlan/domain/plannedServings';
import { usePlannedRecipes } from '#features/mealPlan/hooks/usePlannedRecipe';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { emitTutorialEvent } from '#domain/tutorialEvents';
import type { ActiveSheet } from '#hooks/ui/useActiveSheet';
import { toDateKey } from '#domain/dateKey';
import type { ActiveMealPlan } from './useActiveMealPlan';

interface UseMealPlanItemHandlersOptions {
  plan: ActiveMealPlan;
  selectedDate: Date;
  sheets: ActiveSheet<MealPlanSheet>;
}

/** What a meal on the plan does when completed, cooked, added or opened. */
export function useMealPlanItemHandlers({
  plan: { activePlanId, mealPlan, meals },
  selectedDate,
  sheets,
}: UseMealPlanItemHandlersOptions) {
  const { toRecipeDetail } = useAppNavigation();
  const { createItem, toggleCompleted, deleteItem } = useMealPlanItemActions();
  // The meal being cooked, kept once its sheet closes: a review follows it.
  const [pendingCook, setCooking] = useState<PlannedCook | null>(null);
  const recipeIds = meals.flatMap(meal =>
    meal.recipe ? [meal.recipe.id] : [],
  );
  const cards = usePlannedRecipes(recipeIds);
  const cardOf = (recipeId: string) =>
    cards.find(card => card?.id === recipeId) ?? null;
  const toggle = (id: string, isCompleted: boolean, hasRecipe: boolean) => {
    const item = meals.find(meal => meal.id === id);
    if (!item || !mealPlan) return;

    // A recipe meal is cooked as it is completed, once: a meal a cook already
    // completed is checked again with nothing more cooked or deducted.
    if (!isCompleted && hasRecipe && item.recipe && !item.cookingLogId) {
      const card = cardOf(item.recipe.id);
      setCooking({
        id: item.id,
        recipeId: item.recipe.id,
        recipeName: card?.name ?? item.customMealName ?? '',
        defaultServings: plannedServings(item, mealPlan),
      });
      sheets.open({ type: 'cook' });
      return;
    }

    // Unchecking, a custom meal, or a meal already cooked
    void toggleCompleted(id);
  };

  // Without the reviewed cook, completing the meal lets the API deduct its
  // recipe's ingredients when shouldDeductFromPantry is set.
  const markCooked = (input: {
    servings: number;
    shouldDeductFromPantry: boolean;
    notes?: string;
  }) => {
    if (!pendingCook) return;
    void toggleCompleted(pendingCook.id, {
      shouldDeductFromPantry: input.shouldDeductFromPantry,
      servings: input.servings,
      notes: input.notes,
    }).then(cooked => {
      if (cooked) emitTutorialEvent('recipe.cooked');
    });
    setCooking(null);
  };

  const add = async (
    meal: { recipeId: string } | { customMealName: string },
    mealType: MealType,
  ) => {
    if (!activePlanId) return;
    const result = await createItem({
      mealPlanId: activePlanId,
      meal,
      mealType,
      plannedOn: toDateKey(selectedDate),
    });
    if (result) sheets.close('addMeal');
  };

  return {
    pendingCook,
    toggle,
    markCooked,
    remove: (id: string) => {
      void deleteItem(id);
    },
    addRecipe: (recipeId: string, mealType: MealType) =>
      add({ recipeId }, mealType),
    addCustomMeal: (name: string, mealType: MealType) =>
      add({ customMealName: name }, mealType),
    open: (id: string) => {
      const recipeId = meals.find(meal => meal.id === id)?.recipe?.id;
      if (recipeId) toRecipeDetail({ recipeId });
    },
  };
}

export type MealPlanItemHandlers = ReturnType<typeof useMealPlanItemHandlers>;
