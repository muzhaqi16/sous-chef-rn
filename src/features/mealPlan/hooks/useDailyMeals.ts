import { useTranslation } from '#i18n';
import { MEAL_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import {
  daysWithMealsOf,
  mealSlotsOf,
  type MealSlot,
} from '#features/mealPlan/domain/dayMeals';
import { usePlannedRecipeNames } from '#features/mealPlan/hooks/usePlannedRecipe';
import { toDateKey } from '#domain/dateKey';

export interface MealTypeGroup extends MealSlot {
  label: string;
}

export function useDailyMeals(
  meals: readonly PlannedMeal[],
  selectedDate: Date,
) {
  const { t } = useTranslation('mealPlan');
  // A meal's day is a `LocalDate` key: compared as one, never through an
  // instant, which reads the key as UTC midnight.
  const selectedDay = toDateKey(selectedDate);
  const dayMeals = meals.filter(meal => meal.plannedOn === selectedDay);
  const recipeNames = usePlannedRecipeNames(dayMeals);
  const dailyMeals: MealTypeGroup[] = mealSlotsOf(dayMeals, recipeNames).map(
    slot => ({ ...slot, label: t(MEAL_TYPE_LABEL_KEYS[slot.mealType]) }),
  );

  return {
    dailyMeals,
    // A day with no meal yields no groups, core slots included.
    isEmpty: dailyMeals.length === 0,
    /** Date keys of every day holding a meal, for the calendar's markers. */
    daysWithMeals: daysWithMealsOf(meals),
  };
}
