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

/** A plan's nutrition, from the meals that state it. */
export interface NutritionSummary {
  readonly totalCalories: number;
  readonly avgDailyCalories: number;
  readonly avgDailyProtein: number;
  readonly avgDailyCarbs: number;
  readonly avgDailyFat: number;
  readonly totalMeals: number;
  readonly mealsWithNutrition: number;
  readonly coveragePercentage: number;
}
