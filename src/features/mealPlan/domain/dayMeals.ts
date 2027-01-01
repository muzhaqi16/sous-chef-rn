import type { DaySpan } from '#domain/dateKey';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import type { MealType, PlannedMeal } from '#entities/mealPlan/domain/mealPlan';

// Shown, even empty, once a day has any meal, so each slot offers its own add;
// Brunch and Dessert appear only when they hold a meal.
const CORE_MEAL_TYPES: readonly MealType[] = [
  'BREAKFAST',
  'LUNCH',
  'DINNER',
  'SNACK',
];

/** One of a day's meals, such as its dinner, and what is planned for it. */
export interface MealSlot {
  readonly mealType: MealType;
  readonly items: PlannedMeal[];
}

/**
 * A day's meals by type in the day's order, by name within a type. A day with
 * no meal has no slots, core ones included.
 */
export function mealSlotsOf(
  dayMeals: readonly PlannedMeal[],
  recipeNames: ReadonlyMap<string, string>,
): MealSlot[] {
  if (dayMeals.length === 0) return [];
  const nameOf = ({ recipe, customMealName }: PlannedMeal) =>
    (recipe ? recipeNames.get(recipe.id) : undefined) ?? customMealName ?? '';
  return MEAL_TYPE_ORDER.map(mealType => ({
    mealType,
    items: dayMeals
      .filter(meal => meal.mealType === mealType)
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b))),
  })).filter(
    ({ mealType, items }) =>
      items.length > 0 || CORE_MEAL_TYPES.includes(mealType),
  );
}

/** The days holding a meal, for the marks a calendar puts on them. */
export const daysWithMealsOf = (meals: readonly PlannedMeal[]): Set<string> =>
  new Set(meals.map(meal => meal.plannedOn));

/** Whether a plan covers a day; one with no dates known covers any. */
export const coversDay = (
  { startsOn, endsOn }: Partial<DaySpan>,
  day: string,
): boolean => (!startsOn || day >= startsOn) && (!endsOn || day <= endsOn);

/**
 * The day an add with no day of its own goes to while a week shows, so that it
 * lands in view: the selected day, else today, else the week's first, each only
 * where the plan covers it.
 */
export function dayToAddTo(
  week: readonly string[],
  {
    selected,
    today,
    plan,
  }: { selected: string; today: string; plan: Partial<DaySpan> },
): string {
  const open = week.filter(day => coversDay(plan, day));
  return (
    [selected, today].find(day => open.includes(day)) ?? open[0] ?? selected
  );
}
