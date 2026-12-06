import { useTranslation } from '#i18n';
import { MEAL_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import type { MealPlanItemRow } from '#entities/mealPlan/mealPlanRows.generated';
import { MealType } from '#graphql/generated/schemaTypes';
import { usePlannedRecipes } from '#features/mealPlan/hooks/usePlannedRecipe';
import { toDateKey } from '#utils/dateUtils';

// Shown, even empty, once a day has any meal, so each slot offers its own add;
// Brunch and Dessert appear only when they hold a meal.
const CORE_MEAL_TYPES: MealType[] = [
  MealType.Breakfast,
  MealType.Lunch,
  MealType.Dinner,
  MealType.Snack,
];

export interface MealTypeGroup {
  mealType: MealType;
  label: string;
  items: MealPlanItemRow[];
}

export function useDailyMeals(meals: MealPlanItemRow[], selectedDate: Date) {
  const { t } = useTranslation();
  // A meal's day is a `LocalDate` key: compared as one, never through an
  // instant, which reads the key as UTC midnight.
  const selectedDay = toDateKey(selectedDate);
  const dayMeals = meals.filter(meal => meal.date === selectedDay);
  const recipeNames = usePlannedRecipes(
    dayMeals.flatMap(meal => (meal.recipe ? [meal.recipe.id] : [])),
  );
  const nameOfRecipe = new Map(
    recipeNames.flatMap(card => (card ? [[card.id, card.name]] : [])),
  );
  const mealName = (meal: MealPlanItemRow) =>
    (meal.recipe ? nameOfRecipe.get(meal.recipe.id) : undefined) ??
    meal.customMealName ??
    '';

  // Core slots are only surfaced once the day has at least one meal; a fully
  // empty day returns no groups so the dedicated EmptyDayState shows instead.
  const hasAnyMeal = dayMeals.length > 0;
  // Grouped by meal type in its defined order, by name within a type.
  const dailyMeals: MealTypeGroup[] = MEAL_TYPE_ORDER.map(mealType => ({
    mealType,
    label: t(MEAL_TYPE_LABEL_KEYS[mealType]),
    items: dayMeals
      .filter(meal => meal.mealType === mealType)
      .sort((a, b) => mealName(a).localeCompare(mealName(b))),
  })).filter(
    group =>
      group.items.length > 0 ||
      (hasAnyMeal && CORE_MEAL_TYPES.includes(group.mealType)),
  );

  return {
    dailyMeals,
    // A day with no meal yields no groups, core slots included.
    isEmpty: dailyMeals.length === 0,
    /** Date keys of every day holding a meal, for the calendar's markers. */
    daysWithMeals: new Set(meals.map(meal => meal.date)),
  };
}
