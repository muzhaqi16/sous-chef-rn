import { aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { aRecipe } from '#/test-utils/builders/recipe';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import type { MealType, PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { useDailyMeals } from '../useDailyMeals';

const DAY = new Date(2025, 5, 15);
// A meal's day is a `LocalDate` key: the day itself, never an instant.
const DAY_KEY = '2025-06-15';
const NEXT_DAY_KEY = '2025-06-16';

/** A meal named by itself on the selected day, unless said. */
const meal = (
  id: string,
  mealType: MealType,
  fields: Partial<PlannedMeal> = {},
) => aPlannedMeal({ id, plannedOn: DAY_KEY, mealType, ...fields });

/** The groups' meals by id, slot by slot. */
const idsBySlot = (groups: readonly { items: readonly PlannedMeal[] }[]) =>
  groups.map(group => group.items.map(item => item.id));

const renderDay = (
  meals: readonly PlannedMeal[],
  { day = DAY, seed = [] }: { day?: Date; seed?: Seed[] } = {},
) => renderHookOnDevice(() => useDailyMeals(meals, day), { seed });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useDailyMeals', () => {
  it('is empty on a day with no meal, its core slots still there', () => {
    const { result } = renderDay([
      meal('next', 'LUNCH', { plannedOn: NEXT_DAY_KEY }),
    ]);

    expect(idsBySlot(result.current.dailyMeals)).toEqual([[], [], [], []]);
    expect(result.current.isEmpty).toBe(true);
  });

  // Local midnight is the previous UTC day east of UTC, and the last minute
  // is the next UTC day west of it: neither end of the day may shift the key.
  it.each([
    ['its first minute', new Date(2025, 5, 15, 0, 0)],
    ['noon', new Date(2025, 5, 15, 12, 0)],
    ['its last minute', new Date(2025, 5, 15, 23, 59)],
  ])('shows the day of the selected local date at %s', (_label, day) => {
    const { result } = renderDay(
      [
        meal('before', 'LUNCH', { plannedOn: '2025-06-14' }),
        meal('on', 'LUNCH'),
        meal('after', 'LUNCH', { plannedOn: NEXT_DAY_KEY }),
      ],
      { day },
    );

    expect(idsBySlot(result.current.dailyMeals).flat()).toEqual(['on']);
  });

  // Each core slot offers its own add; Brunch and Dessert show only holding a
  // meal.
  it('groups a day’s meals by type in the day’s order, its core slots even empty', () => {
    const { result } = renderDay([
      meal('dessert', 'DESSERT'),
      meal('dinner', 'DINNER'),
      meal('breakfast', 'BREAKFAST'),
    ]);

    expect(result.current.isEmpty).toBe(false);
    expect(result.current.dailyMeals.map(group => group.label)).toEqual([
      'Breakfast',
      'Lunch',
      'Snack',
      'Dinner',
      'Dessert',
    ]);
    expect(idsBySlot(result.current.dailyMeals)).toEqual([
      ['breakfast'],
      [],
      [],
      ['dinner'],
      ['dessert'],
    ]);
  });

  it('sorts a slot’s meals by name, a meal of its own by its own name', () => {
    const { result } = renderDay(
      [
        meal('waffles', 'BREAKFAST', { recipe: { id: 'r-waffles' } }),
        meal('soup', 'BREAKFAST', { customMealName: 'Leftover soup' }),
        meal('eggs', 'BREAKFAST', { recipe: { id: 'r-eggs' } }),
      ],
      {
        seed: [
          aRecipe({ id: 'r-waffles', name: 'Waffles' }),
          aRecipe({ id: 'r-eggs', name: 'Eggs' }),
        ],
      },
    );

    expect(idsBySlot(result.current.dailyMeals)[0]).toEqual([
      'eggs',
      'soup',
      'waffles',
    ]);
  });

  it('marks the days holding a meal by the meals’ own keys, one per day', () => {
    const { result } = renderDay([
      meal('breakfast', 'BREAKFAST'),
      meal('dinner', 'DINNER'),
      meal('later', 'LUNCH', { plannedOn: '2025-07-01' }),
    ]);

    expect([...result.current.daysWithMeals].sort()).toEqual([
      DAY_KEY,
      '2025-07-01',
    ]);
  });

  it('follows a meal moved to another slot, then to another day', () => {
    let meals = [meal('moved', 'BREAKFAST'), meal('stays', 'LUNCH')];
    const { result, rerender } = renderHookOnDevice(() =>
      useDailyMeals(meals, DAY),
    );

    meals = [meal('moved', 'DINNER'), meal('stays', 'LUNCH')];
    rerender({});

    expect(idsBySlot(result.current.dailyMeals)).toEqual([
      [],
      ['stays'],
      [],
      ['moved'],
    ]);

    meals = [meal('moved', 'DINNER', { plannedOn: NEXT_DAY_KEY })];
    rerender({});

    expect([...result.current.daysWithMeals]).toEqual([NEXT_DAY_KEY]);
    expect(result.current.isEmpty).toBe(true);
  });
});
