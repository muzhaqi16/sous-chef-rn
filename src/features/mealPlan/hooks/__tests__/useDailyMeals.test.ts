import type { InMemoryCache } from '@apollo/client';
import {
  renderHookWithApollo,
  seedCache,
} from '#/test-utils/apolloMockProvider';
import { recipeDinner } from '#/test-utils/fixtures/mealPlanFixtures';
import type { MealPlanItemRow } from '#entities/mealPlan/mealPlanRows.generated';
import {
  PlannedRecipe_RecipeFragmentDoc,
  type PlannedRecipe_RecipeFragment,
} from '#features/mealPlan/hooks/usePlannedRecipe.generated';
import { useDailyMeals } from '../useDailyMeals';
import { MealType } from '#graphql/generated/schemaTypes';

const today = new Date(2025, 5, 15); // June 15, 2025
// A meal's day is a `LocalDate` key: the day itself, never an instant.
const todayKey = '2025-06-15';
const otherDayKey = '2025-06-16';

/** A meal as its row holds it; its recipe's name is the planner's card. */
const makeItem = (
  overrides: Partial<{
    id: string;
    date: string;
    mealType: MealType;
    recipe: { name: string } | null;
    customMealName: string | null;
  }>,
): MealPlanItemRow & { recipeName: string | null } => {
  const { recipe, ...rest } = overrides;
  const name = recipe === null ? null : recipe?.name ?? 'Omelette';
  return {
    ...recipeDinner({
      id: 'item-1',
      date: todayKey,
      mealType: MealType.Breakfast,
      customMealName: null,
      // One recipe per name: the cache normalizes cards by id.
      recipe: name
        ? { __typename: 'Recipe', version: 1, id: `recipe-${name}` }
        : null,
      ...rest,
    }),
    recipeName: name,
  };
};

/** The planner's card for a recipe. */
const card = (id: string, name: string): PlannedRecipe_RecipeFragment => ({
  __typename: 'Recipe',
  version: 1,
  id,
  name,
  imageUrl: null,
  servings: 2,
  totalTimeMinutes: 20,
});

/** The recipe cards the planner holds for these meals. */
const seed = (items: ReturnType<typeof makeItem>[]) =>
  seedCache(
    items.flatMap(({ recipe, recipeName }) =>
      recipe && recipeName
        ? [
            {
              data: card(recipe.id, recipeName),
              fragment: PlannedRecipe_RecipeFragmentDoc,
              fragmentName: 'PlannedRecipe_recipe',
            },
          ]
        : [],
    ),
  );

const renderDailyMeals = (
  items: ReturnType<typeof makeItem>[],
  cache: InMemoryCache = seed(items),
  selectedDate: Date = today,
) =>
  renderHookWithApollo(
    ({ meals }: { meals: MealPlanItemRow[] }) =>
      useDailyMeals(meals, selectedDate),
    { cache, initialProps: { meals: items } },
  );

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useDailyMeals', () => {
  it('returns empty state when no items match the date', () => {
    const items = [makeItem({ date: otherDayKey })];

    const { result } = renderDailyMeals(items);

    expect(result.current.dailyMeals).toEqual([]);
    expect(result.current.isEmpty).toBe(true);
  });

  it('shows only the meals of the selected day, by their day key', () => {
    const items = [
      makeItem({ id: 'before', date: '2025-06-14', mealType: MealType.Lunch }),
      makeItem({ id: 'on', date: todayKey, mealType: MealType.Lunch }),
      makeItem({ id: 'after', date: otherDayKey, mealType: MealType.Lunch }),
    ];

    const { result } = renderDailyMeals(items);

    expect(
      result.current.dailyMeals
        .find(g => g.mealType === 'LUNCH')
        ?.items.map(i => i.id),
    ).toEqual(['on']);
  });

  // Local midnight is the previous UTC day east of UTC, and the last minute
  // is the next UTC day west of it: neither end of the day may shift the key.
  it.each([
    ['its first minute', new Date(2025, 5, 15, 0, 0)],
    ['noon', new Date(2025, 5, 15, 12, 0)],
    ['its last minute', new Date(2025, 5, 15, 23, 59)],
  ])('shows the day of the selected local date at %s', (_label, selected) => {
    const items = [
      makeItem({ id: 'before', date: '2025-06-14', mealType: MealType.Lunch }),
      makeItem({ id: 'on', date: todayKey, mealType: MealType.Lunch }),
      makeItem({ id: 'after', date: otherDayKey, mealType: MealType.Lunch }),
    ];

    const { result } = renderDailyMeals(items, seed(items), selected);

    expect(
      result.current.dailyMeals.flatMap(group => group.items.map(i => i.id)),
    ).toEqual(['on']);
  });

  it('groups items by meal type in correct order', () => {
    const items = [
      makeItem({
        id: 'i1',
        mealType: MealType.Dinner,
        recipe: { name: 'Steak' },
      }),
      makeItem({
        id: 'i2',
        mealType: MealType.Breakfast,
        recipe: { name: 'Omelette' },
      }),
      makeItem({
        id: 'i3',
        mealType: MealType.Lunch,
        recipe: { name: 'Salad' },
      }),
    ];

    const { result } = renderDailyMeals(items);

    // Core slots are always shown once a day has any meal — the empty Snack
    // slot appears between Lunch and Dinner per MEAL_TYPE_ORDER.
    expect(result.current.isEmpty).toBe(false);
    expect(result.current.dailyMeals.map(g => g.mealType)).toEqual([
      'BREAKFAST',
      'LUNCH',
      'SNACK',
      'DINNER',
    ]);
  });

  it('provides correct labels for meal types', () => {
    const items = [
      makeItem({ id: 'i1', mealType: MealType.Breakfast }),
      makeItem({
        id: 'i2',
        mealType: MealType.Snack,
        recipe: { name: 'Chips' },
      }),
    ];

    const { result } = renderDailyMeals(items);

    // [1] is now the empty Lunch core slot; Snack moves to [2].
    expect(result.current.dailyMeals[0]!.label).toBe('Breakfast');
    expect(result.current.dailyMeals[2]!.label).toBe('Snack');
  });

  it('sorts items within a group by recipe name', () => {
    const items = [
      makeItem({
        id: 'i1',
        mealType: MealType.Breakfast,
        recipe: { name: 'Waffles' },
      }),
      makeItem({
        id: 'i2',
        mealType: MealType.Breakfast,
        recipe: { name: 'Eggs' },
      }),
    ];

    const { result } = renderDailyMeals(items);

    expect(result.current.dailyMeals[0]!.items[0]!.id).toBe('i2'); // Eggs before Waffles
    expect(result.current.dailyMeals[0]!.items[1]!.id).toBe('i1');
  });

  it('shows core meal slots (even empty) once a day has any meal', () => {
    const items = [
      makeItem({
        id: 'i1',
        mealType: MealType.Dinner,
        recipe: { name: 'Steak' },
      }),
    ];

    const { result } = renderDailyMeals(items);

    // Core slots Breakfast/Lunch/Snack/Dinner all render (Dinner holds the meal,
    // the rest are empty add-affordances); non-core empties (Brunch/Dessert) stay
    // hidden.
    expect(result.current.isEmpty).toBe(false);
    expect(result.current.dailyMeals.map(g => g.mealType)).toEqual([
      'BREAKFAST',
      'LUNCH',
      'SNACK',
      'DINNER',
    ]);
    expect(
      result.current.dailyMeals.find(g => g.mealType === 'DINNER')?.items,
    ).toHaveLength(1);
    expect(
      result.current.dailyMeals.find(g => g.mealType === 'BREAKFAST')?.items,
    ).toHaveLength(0);
  });

  it('handles customMealName when recipe is null', () => {
    const items = [
      makeItem({
        id: 'i1',
        mealType: MealType.Lunch,
        recipe: null,
        customMealName: 'Leftover soup',
      }),
    ];

    const { result } = renderDailyMeals(items);

    expect(
      result.current.dailyMeals.find(g => g.mealType === 'LUNCH')?.items,
    ).toHaveLength(1);
  });
  it('regroups a meal moved to another slot', () => {
    const items = [
      makeItem({ id: 'i1', mealType: MealType.Breakfast }),
      makeItem({
        id: 'i2',
        mealType: MealType.Lunch,
        recipe: { name: 'Soup' },
      }),
    ];
    const { result, rerender } = renderDailyMeals(items);

    rerender({
      meals: [makeItem({ id: 'i1', mealType: MealType.Dinner }), items[1]!],
    });

    expect(
      result.current.dailyMeals
        .find(g => g.mealType === 'DINNER')
        ?.items.map(i => i.id),
    ).toEqual(['i1']);
    expect(
      result.current.dailyMeals.find(g => g.mealType === 'BREAKFAST')?.items,
    ).toHaveLength(0);
  });

  it('marks the days holding a meal by the meals own keys, one per day', () => {
    const items = [
      makeItem({ id: 'i1', date: todayKey }),
      makeItem({ id: 'i2', date: todayKey, mealType: MealType.Dinner }),
      makeItem({ id: 'i3', date: '2025-07-01', mealType: MealType.Lunch }),
    ];

    const { result } = renderDailyMeals(items);

    expect([...result.current.daysWithMeals].sort()).toEqual([
      todayKey,
      '2025-07-01',
    ]);
  });

  it('marks every day holding a meal, and follows a meal moved to another day', () => {
    const items = [makeItem({ id: 'i1' })];
    const { result, rerender } = renderDailyMeals(items);

    expect([...result.current.daysWithMeals]).toEqual([todayKey]);

    rerender({ meals: [makeItem({ id: 'i1', date: otherDayKey })] });

    expect([...result.current.daysWithMeals]).toEqual([otherDayKey]);
    expect(result.current.isEmpty).toBe(true);
  });
});
