import { aPlannedMeal } from '#/test-utils/builders/mealPlan';
import {
  duplicatePlan,
  type SourcePlan,
} from '#features/mealPlan/utils/duplicatePlan';

/**
 * The copy rules are the server's, read out of `MealPlanService.duplicateMealPlan`:
 * the same span or nothing, every meal shifted by the same offset, and the plan's
 * own settings carried over. Every day is a `LocalDate` key, counted as a
 * calendar day.
 */

let next = 0;
const mintId = () => `minted-${++next}`;
beforeEach(() => {
  next = 0;
});

/** A week: a recipe dinner on its first day, leftovers for lunch on its third. */
const source: SourcePlan = {
  plan: {
    description: 'A week of food',
    planType: 'WEEKLY',
    servings: 4,
    budget: { amount: 90, currencyCode: 'USD' },
    homeId: 'home-1',
    startsOn: '2026-01-05',
    endsOn: '2026-01-11',
  },
  meals: [
    aPlannedMeal({
      id: 'mpi-1',
      recipe: { id: 'recipe-1' },
      customMealName: null,
      servings: 2,
      notes: 'double the sauce',
    }),
    aPlannedMeal({ id: 'mpi-2', plannedOn: '2026-01-07', mealType: 'LUNCH' }),
  ],
};

const [dinner, lunch] = source.meals;

const nextWeek = {
  newName: 'Week Two',
  newStartDate: '2026-01-12',
  newEndDate: '2026-01-18',
  mintId,
};

describe('duplicating a meal plan the device holds', () => {
  it('refuses a range of a different length, as the server does', () => {
    expect(
      duplicatePlan(source, {
        ...nextWeek,
        newEndDate: '2026-01-19',
      }),
    ).toBe('duration-differs');
  });

  it('carries the plan settings over under the new name and dates', () => {
    const result = duplicatePlan(source, nextWeek);
    if (typeof result === 'string') throw new Error(result);

    expect(result.plan).toEqual({
      id: 'minted-1',
      name: 'Week Two',
      startsOn: '2026-01-12',
      endsOn: '2026-01-18',
      planType: 'WEEKLY',
      description: 'A week of food',
      servings: 4,
      budget: { amount: 90, currencyCode: 'USD' },
      homeId: 'home-1',
    });
  });

  it('refuses a range one day shorter too', () => {
    expect(
      duplicatePlan(source, { ...nextWeek, newEndDate: '2026-01-17' }),
    ).toBe('duration-differs');
  });

  it('copies a one-day plan onto one day', () => {
    const result = duplicatePlan(
      {
        plan: {
          ...source.plan,
          startsOn: '2026-01-05',
          endsOn: '2026-01-05',
        },
        meals: [dinner!],
      },
      { ...nextWeek, newStartDate: '2026-02-01', newEndDate: '2026-02-01' },
    );
    if (typeof result === 'string') throw new Error(result);

    expect(result.plan.startsOn).toBe('2026-02-01');
    expect(result.plan.endsOn).toBe('2026-02-01');
    expect(result.meals.map(i => i.plannedOn)).toEqual(['2026-02-01']);
  });

  it('shifts every meal by the same offset', () => {
    const result = duplicatePlan(source, nextWeek);
    if (typeof result === 'string') throw new Error(result);

    expect(result.meals.map(i => i.plannedOn)).toEqual([
      '2026-01-12',
      '2026-01-14',
    ]);
  });

  it('keeps each meal on its day of the plan across a month boundary', () => {
    const result = duplicatePlan(source, {
      ...nextWeek,
      newStartDate: '2026-01-28',
      newEndDate: '2026-02-03',
    });
    if (typeof result === 'string') throw new Error(result);

    // The first day and the third: the 28th and, past the 31st, the 30th.
    expect(result.meals.map(i => i.plannedOn)).toEqual([
      '2026-01-28',
      '2026-01-30',
    ]);
  });

  it('counts a week holding a 23-hour day as seven days, and shifts by days', () => {
    // 8 March 2026 loses an hour in the US; 29 March does in Europe.
    const springWeek: SourcePlan = {
      plan: { ...source.plan, startsOn: '2026-03-02', endsOn: '2026-03-08' },
      meals: [
        { ...dinner!, plannedOn: '2026-03-02' },
        { ...lunch!, plannedOn: '2026-03-08' },
      ],
    };

    const result = duplicatePlan(springWeek, {
      ...nextWeek,
      newStartDate: '2026-03-23',
      newEndDate: '2026-03-29',
    });
    if (typeof result === 'string') throw new Error(result);

    expect(result.meals.map(i => i.plannedOn)).toEqual([
      '2026-03-23',
      '2026-03-29',
    ]);
  });

  it('copies a plan back onto earlier dates', () => {
    const result = duplicatePlan(source, {
      ...nextWeek,
      newStartDate: '2025-12-29',
      newEndDate: '2026-01-04',
    });
    if (typeof result === 'string') throw new Error(result);

    expect(result.meals.map(i => i.plannedOn)).toEqual([
      '2025-12-29',
      '2025-12-31',
    ]);
  });

  it('names every meal by its recipe or its own name', () => {
    const result = duplicatePlan(source, nextWeek);
    if (typeof result === 'string') throw new Error(result);

    expect(result.meals.map(i => i.meal)).toEqual([
      { recipeId: 'recipe-1' },
      { customMealName: 'Leftovers' },
    ]);
  });

  it('parents every meal to the minted plan and mints its own id', () => {
    const result = duplicatePlan(source, nextWeek);
    if (typeof result === 'string') throw new Error(result);

    expect(result.meals.map(i => i.mealPlanId)).toEqual([
      'minted-1',
      'minted-1',
    ]);
    expect(result.meals.map(i => i.id)).toEqual(['minted-2', 'minted-3']);
  });

  it('omits a meal that names neither a recipe nor itself', () => {
    const result = duplicatePlan(
      {
        ...source,
        meals: [{ ...dinner!, recipe: null, customMealName: null }, lunch!],
      },
      nextWeek,
    );
    if (typeof result === 'string') throw new Error(result);

    // A meal is sent naming one or the other: there is nothing to send.
    expect(result.meals).toHaveLength(1);
    expect(result.skipped).toEqual([
      { sourceId: 'mpi-1', reason: 'meal-has-no-reference' },
    ]);
  });

  it('leaves an absent servings or note unstated', () => {
    const result = duplicatePlan(source, nextWeek);
    if (typeof result === 'string') throw new Error(result);

    expect(result.meals[1]).not.toHaveProperty('servings');
    expect(result.meals[1]).not.toHaveProperty('notes');
    expect(result.meals[0]?.servings).toBe(2);
    expect(result.meals[0]?.notes).toBe('double the sauce');
  });
});
