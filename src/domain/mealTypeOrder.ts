import type { MealType } from '#entities/mealPlan/domain/mealPlan';

const MEAL_TYPE_RANK: Record<MealType, number> = {
  BREAKFAST: 0,
  BRUNCH: 1,
  LUNCH: 2,
  SNACK: 3,
  DINNER: 4,
  DESSERT: 5,
};

const isMealType = (value: string): value is MealType =>
  value in MEAL_TYPE_RANK;

/** Every meal type in the day's order. */
export const MEAL_TYPE_ORDER: readonly MealType[] = Object.keys(MEAL_TYPE_RANK)
  .filter(isMealType)
  .sort((a, b) => MEAL_TYPE_RANK[a] - MEAL_TYPE_RANK[b]);
