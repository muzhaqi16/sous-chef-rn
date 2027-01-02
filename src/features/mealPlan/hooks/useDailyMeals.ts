import { useTranslation } from '#i18n';
import { MEAL_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import type { MealType, PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { usePlannedRecipes } from '#features/mealPlan/hooks/usePlannedRecipe';
import { toDateKey } from '#domain/dateKey';

// Each has its group even empty, to offer an add of its own; Brunch and Dessert
// have one only when they hold a meal.
const CORE_MEAL_TYPES: readonly MealType[] = [
  'BREAKFAST',
  'LUNCH',
  'DINNER',
  'SNACK',
];

export interface MealTypeGroup<Meal extends PlannedMeal = PlannedMeal> {
  mealType: MealType;
  label: string;
  items: Meal[];
}

export function useDailyMeals<Meal extends PlannedMeal>(
  meals: readonly Meal[],
  selectedDate: Date,
) {
  const { t } = useTranslation('mealPlan');
  // A meal's day is a `LocalDate` key: compared as one, never through an
  // instant, which reads the key as UTC midnight.
  const selectedDay = toDateKey(selectedDate);
  const dayMeals = meals.filter(meal => meal.plannedOn === selectedDay);
  const recipeNames = usePlannedRecipes(
    dayMeals.flatMap(meal => (meal.recipe ? [meal.recipe.id] : [])),
  );
  const nameOfRecipe = new Map(
    recipeNames.flatMap(card => (card ? [[card.id, card.name]] : [])),
  );
  const mealName = (meal: PlannedMeal) =>
    (meal.recipe ? nameOfRecipe.get(meal.recipe.id) : undefined) ??
    meal.customMealName ??
    '';

  // Grouped by meal type in its defined order, by name within a type.
  const dailyMeals: MealTypeGroup<Meal>[] = MEAL_TYPE_ORDER.map(mealType => ({
    mealType,
    label: t(MEAL_TYPE_LABEL_KEYS[mealType]),
    items: dayMeals
      .filter(meal => meal.mealType === mealType)
      .sort((a, b) => mealName(a).localeCompare(mealName(b))),
  })).filter(
    group => group.items.length > 0 || CORE_MEAL_TYPES.includes(group.mealType),
  );

  return {
    dailyMeals,
    isEmpty: dayMeals.length === 0,
    /** Date keys of every day holding a meal, for the calendar's markers. */
    daysWithMeals: new Set(meals.map(meal => meal.plannedOn)),
  };
}
