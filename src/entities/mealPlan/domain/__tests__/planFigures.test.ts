import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import {
  goalProgressOf,
  goalsPassed,
  planNutritionOf,
  type MealIntake,
  type NutritionGoals,
  type ServingNutrition,
} from '#entities/mealPlan/domain/planFigures';

const MONDAY = '2026-12-28';
const TUESDAY = '2026-12-29';
const WEDNESDAY = '2026-12-30';

const UNKNOWN: ServingNutrition = {
  calories: null,
  protein: null,
  carbs: null,
  fat: null,
};
const NO_GOALS: NutritionGoals = UNKNOWN;

/** A meal stating only what is given; null states nothing at all. */
const meal = (
  plannedOn: string,
  mealType: MealType,
  serving: Partial<ServingNutrition> | null,
): MealIntake => ({
  plannedOn,
  mealType,
  serving: serving && { ...UNKNOWN, ...serving },
});

/** Breakfast, lunch and dinner on a day, each of these calories. */
const fullDay = (plannedOn: string, calories: number): MealIntake[] =>
  (['BREAKFAST', 'LUNCH', 'DINNER'] as const).map(mealType =>
    meal(plannedOn, mealType, { calories }),
  );

describe("a plan's nutrition", () => {
  it('averages a nutrient over the days that state it', () => {
    expect(
      planNutritionOf([
        meal(MONDAY, 'LUNCH', { calories: 400, protein: 20 }),
        meal(MONDAY, 'DINNER', { calories: 600 }),
        meal(TUESDAY, 'DINNER', { calories: 500 }),
        meal(WEDNESDAY, 'DINNER', null),
      ]),
    ).toEqual({
      dailyAverage: { calories: 750, protein: 20, carbs: null, fat: null },
      totalMeals: 4,
      mealsWithNutrition: 3,
      coveragePercentage: 75,
    });
  });
});

describe('progress towards daily goals', () => {
  const goals = { ...NO_GOALS, calories: 2000 };

  it('is none with no goal set, zero being none', () => {
    const meals = fullDay(MONDAY, 600);

    expect(goalProgressOf(meals, NO_GOALS)).toBeNull();
    expect(goalProgressOf(meals, { ...NO_GOALS, calories: 0 })).toBeNull();
  });

  it('scores the full days alone', () => {
    const progress = goalProgressOf(
      [
        ...fullDay(MONDAY, 600),
        ...fullDay(TUESDAY, 800),
        meal(WEDNESDAY, 'DINNER', { calories: 300 }),
      ],
      { ...goals, protein: null },
    );

    expect(progress?.nutrients).toEqual({
      calories: {
        target: 2000,
        current: 2100,
        percentage: 105,
        status: 'ON_TARGET',
      },
      protein: null,
      carbs: null,
      fat: null,
    });
    expect(progress?.scored).toEqual({ fullDays: 2, score: 95 });
  });

  it.each<[string, MealIntake[], boolean]>([
    [
      'brunch standing for breakfast and lunch',
      [
        meal(MONDAY, 'BRUNCH', { calories: 900 }),
        meal(MONDAY, 'DINNER', { calories: 900 }),
      ],
      true,
    ],
    [
      'a snack beside them that states nothing',
      [...fullDay(MONDAY, 600), meal(MONDAY, 'SNACK', null)],
      true,
    ],
    ['no breakfast', fullDay(MONDAY, 600).slice(1), false],
    [
      'a second dinner that states nothing',
      [...fullDay(MONDAY, 600), meal(MONDAY, 'DINNER', null)],
      false,
    ],
    [
      'its meals spread over two days',
      [
        ...fullDay(MONDAY, 600).slice(0, 2),
        meal(TUESDAY, 'DINNER', { calories: 600 }),
      ],
      false,
    ],
  ])('takes a day as full, or not: %s', (_day, meals, isFull) => {
    expect(goalProgressOf(meals, goals)?.scored?.fullDays ?? 0).toBe(
      isFull ? 1 : 0,
    );
  });

  it('asks a full day to state every nutrient with a goal', () => {
    expect(
      goalProgressOf(fullDay(MONDAY, 600), { ...goals, protein: 100 })?.scored,
    ).toBeNull();
  });

  it('gives the share of the goal with no full day, and never calls it under', () => {
    expect(
      goalProgressOf(
        [
          meal(MONDAY, 'DINNER', { calories: 600, fat: 90 }),
          meal(TUESDAY, 'DINNER', { calories: 800, fat: 90 }),
          meal(WEDNESDAY, 'DINNER', null),
        ],
        { calories: 2000, protein: 100, carbs: null, fat: 60 },
      ),
    ).toEqual({
      scored: null,
      onlyMealType: 'DINNER',
      nutrients: {
        calories: {
          target: 2000,
          current: 700,
          percentage: 35,
          status: null,
        },
        protein: {
          target: 100,
          current: null,
          percentage: null,
          status: null,
        },
        carbs: null,
        // Over the goal by themselves, whatever else is eaten.
        fat: {
          target: 60,
          current: 90,
          percentage: 150,
          status: 'OVER_TARGET',
        },
      },
    });
  });

  it('names no one type of meal for a plan that holds several', () => {
    expect(
      goalProgressOf(
        [
          meal(MONDAY, 'LUNCH', { calories: 600 }),
          meal(MONDAY, 'DINNER', { calories: 600 }),
        ],
        goals,
      )?.onlyMealType,
    ).toBeNull();
  });

  it("names the goals one day's meals pass by themselves", () => {
    expect(
      goalsPassed(
        { calories: 2300, protein: 105, carbs: null, fat: 400 },
        { calories: 2000, protein: 100, carbs: 200, fat: null },
      ),
    ).toEqual(['calories']);
  });
});
