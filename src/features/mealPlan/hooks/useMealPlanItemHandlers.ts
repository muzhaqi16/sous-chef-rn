import type {
  MealReference,
  MealType,
} from '#entities/mealPlan/domain/mealPlan';
import { useMealPlanItemActions } from '#features/mealPlan/hooks/useMealPlanItemActions';
import { usePlannedMealCook } from '#features/mealPlan/hooks/usePlannedMealCook';
import { useNavigationIntents } from '#platform/screen';
import { toDateKey } from '#domain/dateKey';
import type { ActiveMealPlan } from '#features/mealPlan/hooks/useActiveMealPlan';

interface UseMealPlanItemHandlersOptions {
  plan: ActiveMealPlan;
  selectedDate: Date;
}

/** What a meal on the plan does when completed, cooked, added or opened. */
export function useMealPlanItemHandlers({
  plan: { activePlanId, mealPlan, meals, refetch },
  selectedDate,
}: UseMealPlanItemHandlersOptions) {
  const { toRecipeDetail } = useNavigationIntents();
  const { createItem, deleteItem } = useMealPlanItemActions();
  const { toggle, cook } = usePlannedMealCook({
    mealPlan,
    meals,
    refetch,
    startedFrom: 'plan',
  });

  const add = (meal: MealReference, mealType: MealType) => {
    if (!activePlanId) return;
    void createItem({
      mealPlanId: activePlanId,
      meal,
      mealType,
      plannedOn: toDateKey(selectedDate),
    });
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
