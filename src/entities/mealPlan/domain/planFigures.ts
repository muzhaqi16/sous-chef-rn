import type { MealType } from './mealPlan';

/** What is counted of a meal: kcal of calories, grams of the rest. */
export type Nutrient = 'calories' | 'protein' | 'carbs' | 'fat';

export const NUTRIENTS: readonly Nutrient[] = [
  'calories',
  'protein',
  'carbs',
  'fat',
];

/** One serving of a meal; null where unknown. */
export type ServingNutrition = Readonly<Record<Nutrient, number | null>>;

/** What a person aims to eat in a whole day; null where no goal is set. */
export type NutritionGoals = Readonly<Record<Nutrient, number | null>>;

/** A planned meal as the plan's figures count it: one serving, on its day. */
export interface MealIntake {
  /** Its day, as a `LocalDate` key. */
  readonly plannedOn: string;
  readonly mealType: MealType;
  /** Null where the meal's nutrition is not known. */
  readonly serving: ServingNutrition | null;
}

/** One serving of each of a day's meals, summed; null where no meal states it. */
export interface DayNutrition extends ServingNutrition {
  readonly meals: number;
  readonly mealsWithCalories: number;
}

/** A plan's nutrition, from the meals that state it. */
export interface NutritionSummary {
  /** A day's intake, over the days that state the nutrient; null where none does. */
  readonly dailyAverage: ServingNutrition;
  readonly totalMeals: number;
  readonly mealsWithNutrition: number;
  readonly coveragePercentage: number;
}

/** Where a day's intake of a nutrient stands against the person's goal. */
export type GoalStatus = 'ON_TARGET' | 'UNDER_TARGET' | 'OVER_TARGET';

/** A day's intake of a nutrient against its goal. */
export interface NutrientProgress {
  readonly target: number;
  /** Null where no meal states the nutrient. */
  readonly current: number | null;
  readonly percentage: number | null;
  /** Null where the meals leave room for others that day, so only a share shows. */
  readonly status: GoalStatus | null;
}

/** How a plan meets the person's daily goals. */
export interface GoalProgress {
  /** Over the plan's full days; null while it has none. */
  readonly scored: { readonly fullDays: number; readonly score: number } | null;
  /** The one type of meal the plan holds; null when it holds several, or none. */
  readonly onlyMealType: MealType | null;
  /** Null where no goal is set. */
  readonly nutrients: Readonly<Record<Nutrient, NutrientProgress | null>>;
}

/** The part of a goal, in percent, that counts as meeting it. */
const ON_TARGET = { from: 90, to: 110 };

/** The meals that make a full day, each with the types that stand for it. */
const MAIN_MEALS: readonly (readonly MealType[])[] = [
  ['BREAKFAST', 'BRUNCH'],
  ['LUNCH', 'BRUNCH'],
  ['DINNER'],
];

const sumKnown = (values: readonly (number | null)[]): number | null => {
  const known = values.filter(value => value !== null);
  return known.length > 0
    ? known.reduce((total, value) => total + value, 0)
    : null;
};

const averageKnown = (values: readonly (number | null)[]): number | null => {
  const total = sumKnown(values);
  return total === null
    ? null
    : total / values.filter(value => value !== null).length;
};

const perNutrient = <T>(
  valueOf: (nutrient: Nutrient) => T,
): Record<Nutrient, T> => ({
  calories: valueOf('calories'),
  protein: valueOf('protein'),
  carbs: valueOf('carbs'),
  fat: valueOf('fat'),
});

/** What a person eats on a day, from each meal's serving; null where a meal's is not known. */
export const dayNutritionOf = (
  servings: readonly (ServingNutrition | null)[],
): DayNutrition => ({
  ...perNutrient(nutrient =>
    sumKnown(servings.map(serving => serving?.[nutrient] ?? null)),
  ),
  meals: servings.length,
  mealsWithCalories: servings.filter(
    serving => (serving?.calories ?? null) !== null,
  ).length,
});

const byDay = (
  meals: readonly MealIntake[],
): readonly (readonly MealIntake[])[] => {
  const days = new Map<string, MealIntake[]>();
  for (const meal of meals) {
    days.set(meal.plannedOn, [...(days.get(meal.plannedOn) ?? []), meal]);
  }
  return [...days.values()];
};

/** A day's intake over these days. A day that states none is unknown, never a zero. */
const dailyAverageOf = (
  days: readonly (readonly MealIntake[])[],
): ServingNutrition => {
  const intakes = days.map(meals =>
    dayNutritionOf(meals.map(({ serving }) => serving)),
  );
  return perNutrient(nutrient =>
    averageKnown(intakes.map(intake => intake[nutrient])),
  );
};

/** A plan's nutrition for one person: a serving of each meal. */
export const planNutritionOf = (
  meals: readonly MealIntake[],
): NutritionSummary => {
  const known = meals.filter(({ serving }) =>
    NUTRIENTS.some(nutrient => (serving?.[nutrient] ?? null) !== null),
  );
  return {
    dailyAverage: dailyAverageOf(byDay(meals)),
    totalMeals: meals.length,
    mealsWithNutrition: known.length,
    coveragePercentage:
      meals.length > 0 ? (known.length / meals.length) * 100 : 0,
  };
};

/** The nutrients a goal is set for; a goal of zero is none. */
const goalsSet = (goals: NutritionGoals): readonly Nutrient[] =>
  NUTRIENTS.filter(nutrient => !!goals[nutrient]);

/**
 * Whether the meals cover the day a goal is for: breakfast, lunch and dinner
 * are planned, and each states every nutrient with a goal.
 */
const isFullDay = (
  meals: readonly MealIntake[],
  nutrients: readonly Nutrient[],
): boolean =>
  MAIN_MEALS.every(types => {
    const planned = meals.filter(({ mealType }) => types.includes(mealType));
    return (
      planned.length > 0 &&
      planned.every(({ serving }) =>
        nutrients.every(nutrient => (serving?.[nutrient] ?? null) !== null),
      )
    );
  });

const statusOf = (percentage: number): GoalStatus => {
  if (percentage < ON_TARGET.from) return 'UNDER_TARGET';
  return percentage > ON_TARGET.to ? 'OVER_TARGET' : 'ON_TARGET';
};

/** More than the goal stays so whatever else is eaten; less says nothing of a part of a day. */
const progressOf = (
  current: number | null,
  target: number | null,
  coversDay: boolean,
): NutrientProgress | null => {
  if (!target) return null;
  if (current === null) {
    return { target, current, percentage: null, status: null };
  }
  const percentage = (current / target) * 100;
  const status = statusOf(percentage);
  return {
    target,
    current,
    percentage,
    status: coversDay || status === 'OVER_TARGET' ? status : null,
  };
};

/** The nutrients a day's meals pass the goal of by themselves. */
export const goalsPassed = (
  intake: ServingNutrition,
  goals: NutritionGoals,
): readonly Nutrient[] =>
  NUTRIENTS.filter(
    nutrient =>
      progressOf(intake[nutrient], goals[nutrient], false)?.status ===
      'OVER_TARGET',
  );

/**
 * How a plan meets daily goals; null when none is set. A goal is for a whole
 * day, so only full days are scored: with none, the planned meals show as the
 * share of it they give.
 */
export const goalProgressOf = (
  meals: readonly MealIntake[],
  goals: NutritionGoals,
): GoalProgress | null => {
  const set = goalsSet(goals);
  if (set.length === 0) return null;

  const days = byDay(meals);
  const fullDays = days.filter(day => isFullDay(day, set));
  const hasFullDay = fullDays.length > 0;
  const average = dailyAverageOf(hasFullDay ? fullDays : days);
  const nutrients = perNutrient(nutrient =>
    progressOf(average[nutrient], goals[nutrient], hasFullDay),
  );

  // How close each goal is met, 100 being exactly.
  const closeness = averageKnown(
    set.map(nutrient => {
      const percentage = nutrients[nutrient]?.percentage ?? null;
      return percentage === null
        ? null
        : Math.max(0, 100 - Math.abs(percentage - 100));
    }),
  );
  const [onlyMealType = null, ...others] = new Set(
    meals.map(({ mealType }) => mealType),
  );

  return {
    scored:
      hasFullDay && closeness !== null
        ? { fullDays: fullDays.length, score: closeness }
        : null,
    onlyMealType: others.length > 0 ? null : onlyMealType,
    nutrients,
  };
};
