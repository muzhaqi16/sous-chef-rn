import type {
  MealReference,
  MealType,
} from '#entities/mealPlan/domain/mealPlan';
import { useMealPlanItemActions } from '#features/mealPlan/hooks/useMealPlanItemActions';
import { usePlannedMealCook } from '#features/mealPlan/hooks/usePlannedMealCook';
import { useNavigationIntents } from '#platform/screen';
import type { ActiveMealPlan } from '#features/mealPlan/hooks/useActiveMealPlan';

/** What a meal on the plan does when completed, cooked, added or opened. */
export function useMealPlanItemHandlers({
  activePlanId,
  mealPlan,
  meals,
  refetch,
}: ActiveMealPlan) {
  const { toRecipeDetail } = useNavigationIntents();
  const { createItem, deleteItem } = useMealPlanItemActions();
  const { toggleOn, cook } = usePlannedMealCook({
    meals,
    planOf: () => mealPlan,
    refetch,
    startedFrom: 'plan',
  });

  const add = (meal: MealReference, mealType: MealType, day: string) => {
    if (!activePlanId) return;
    void createItem({
      mealPlanId: activePlanId,
      meal,
      mealType,
      plannedOn: day,
    });
  };

  return {
    toggle: toggleOn(mealPlan),
    cook,
    remove: (id: string) => {
      void deleteItem(id);
    },
    /** Each add goes to `day`, a `YYYY-MM-DD` key. */
    addRecipe: (recipeId: string, mealType: MealType, day: string) =>
      add({ recipeId }, mealType, day),
    addCustomMeal: (name: string, mealType: MealType, day: string) =>
      add({ customMealName: name }, mealType, day),
    open: (id: string) => {
      const recipeId = meals.find(meal => meal.id === id)?.recipe?.id;
      if (recipeId) toRecipeDetail({ recipeId });
    },
  };
}

export type MealPlanItemHandlers = ReturnType<typeof useMealPlanItemHandlers>;
