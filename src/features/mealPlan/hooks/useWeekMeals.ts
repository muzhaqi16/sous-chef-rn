import { useTranslation } from '#i18n';
import { toDateKey, type DaySpan } from '#domain/dateKey';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import {
  coversDay,
  daysWithMealsOf,
  mealSlotsOf,
} from '#features/mealPlan/domain/dayMeals';
import { usePlannedRecipeNames } from '#features/mealPlan/hooks/usePlannedRecipe';
import { MEAL_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';

/** A planned meal beside what it is called, such as "Dinner". */
export interface NamedMeal {
  readonly meal: PlannedMeal;
  readonly mealTypeLabel: string;
}

export interface WeekDay {
  /** The day as a `YYYY-MM-DD` key. */
  readonly key: string;
  readonly date: Date;
  /** Whether the plan covers it; only then does it take a meal. */
  readonly inPlan: boolean;
  /** In the order a day is eaten. */
  readonly meals: readonly NamedMeal[];
}

/** Each of a week's days with its meals, as `useDailyMeals` orders one day's. */
export function useWeekMeals(
  meals: readonly PlannedMeal[],
  weekDays: readonly Date[],
  plan: Partial<DaySpan>,
) {
  const { t } = useTranslation('mealPlan');
  const week = weekDays.map(date => ({ key: toDateKey(date), date }));
  const weekMeals = meals.filter(meal =>
    week.some(({ key }) => key === meal.plannedOn),
  );
  const recipeNames = usePlannedRecipeNames(weekMeals);

  const days: WeekDay[] = week.map(({ key, date }) => ({
    key,
    date,
    inPlan: coversDay(plan, key),
    meals: mealSlotsOf(
      weekMeals.filter(meal => meal.plannedOn === key),
      recipeNames,
    ).flatMap(({ mealType, items }) =>
      items.map(meal => ({
        meal,
        mealTypeLabel: t(MEAL_TYPE_LABEL_KEYS[mealType]),
      })),
    ),
  }));

  return { days, daysWithMeals: daysWithMealsOf(meals) };
}
