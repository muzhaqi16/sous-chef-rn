import type { MealPlan, PlannedMeal } from '#entities/mealPlan/domain/mealPlan';

/** How many a meal is planned for: its own servings, else its plan's. */
export const plannedServings = (
  meal: Pick<PlannedMeal, 'servings'>,
  plan: Pick<MealPlan, 'servings'>,
): number => meal.servings ?? plan.servings;
