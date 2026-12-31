import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import type { MealPlanSheet } from '#features/mealPlan/components/MealPlanSheets';
import { useMealPlanItemActions } from '#features/mealPlan/hooks/useMealPlanItemActions';
import { usePlannedMealCook } from '#features/mealPlan/hooks/usePlannedMealCook';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import type { ActiveSheet } from '#hooks/ui/useActiveSheet';
import { toDateKey } from '#domain/dateKey';
import type { ActiveMealPlan } from '#features/mealPlan/hooks/useActiveMealPlan';

interface UseMealPlanItemHandlersOptions {
  plan: ActiveMealPlan;
  selectedDate: Date;
  sheets: ActiveSheet<MealPlanSheet>;
}

/** What a meal on the plan does when completed, cooked, added or opened. */
export function useMealPlanItemHandlers({
  plan: { activePlanId, mealPlan, meals, refetch },
  selectedDate,
  sheets,
}: UseMealPlanItemHandlersOptions) {
  const { toRecipeDetail } = useAppNavigation();
  const { createItem, deleteItem } = useMealPlanItemActions();
  const { toggle, cook } = usePlannedMealCook({
    mealPlan,
    meals,
    refetch,
    startedFrom: 'plan',
  });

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
    toggle,
    cook,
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
