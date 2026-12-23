/** Where a plan's intake of a nutrient stands against the person's goal. */
export type GoalStatus = 'ON_TARGET' | 'UNDER_TARGET' | 'OVER_TARGET';

/** A nutrient's daily intake over a plan against its goal. */
export interface GoalProgress {
  readonly target: number;
  readonly current: number;
  readonly percentage: number;
  readonly status: GoalStatus;
}

/** How a plan meets the person's nutrition goals; null where a goal is unset. */
export interface NutritionGoals {
  readonly overallScore: number;
  readonly caloriesProgress: GoalProgress | null;
  readonly proteinProgress: GoalProgress | null;
  readonly carbsProgress: GoalProgress | null;
  readonly fatProgress: GoalProgress | null;
}

/** Whether the profile a plan tracks sets any goal; its score means nothing without one. */
export const setsAnyGoal = (goals: NutritionGoals): boolean =>
  [
    goals.caloriesProgress,
    goals.proteinProgress,
    goals.carbsProgress,
    goals.fatProgress,
  ].some(progress => progress !== null);

/** A plan's nutrition, from the meals that state it. */
export interface NutritionSummary {
  readonly avgDailyCalories: number;
  readonly avgDailyProtein: number;
  readonly avgDailyCarbs: number;
  readonly avgDailyFat: number;
  readonly totalMeals: number;
  readonly mealsWithNutrition: number;
  readonly coveragePercentage: number;
}

/** One serving of a meal: kcal and grams; null where unknown. */
export interface ServingNutrition {
  readonly calories: number | null;
  readonly protein: number | null;
  readonly carbs: number | null;
  readonly fat: number | null;
}

/** One serving of each of a day's meals, summed; null where no meal states it. */
export interface DayNutrition extends ServingNutrition {
  readonly meals: number;
  readonly mealsWithCalories: number;
}

const sumKnown = (values: readonly (number | null)[]): number | null => {
  const known = values.filter(value => value !== null);
  return known.length > 0
    ? known.reduce((total, value) => total + value, 0)
    : null;
};

/** What a person eats on a day, from each meal's serving; null where a meal's is not known. */
export const dayNutritionOf = (
  servings: readonly (ServingNutrition | null)[],
): DayNutrition => {
  const calories = servings.map(serving => serving?.calories ?? null);
  return {
    calories: sumKnown(calories),
    protein: sumKnown(servings.map(serving => serving?.protein ?? null)),
    carbs: sumKnown(servings.map(serving => serving?.carbs ?? null)),
    fat: sumKnown(servings.map(serving => serving?.fat ?? null)),
    meals: servings.length,
    mealsWithCalories: calories.filter(value => value !== null).length,
  };
};
