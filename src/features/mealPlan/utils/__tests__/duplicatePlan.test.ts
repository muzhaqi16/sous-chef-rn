import { aPlannedMeal } from '#/test-utils/builders/mealPlan';
import {
  duplicatePlan,
  type SourcePlan,
} from '#features/mealPlan/utils/duplicatePlan';

/**
 * A copy lasts as long as its source, with every meal shifted by the same
 * offset and the plan's own settings carried over. Every day is a `LocalDate`
 * key, counted as a calendar day.
 */

let next = 0;
const mintId = () => `minted-${++next}`;
beforeEach(() => {
  next = 0;
});

/** A week: a recipe dinner on its first day, leftovers for lunch on its third. */
const source: SourcePlan = {
  plan: {
    id: 'plan-1',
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
  mintId,
};

describe('duplicating a meal plan the device holds', () => {
  it('carries the plan settings over under the new name and dates, naming its source', () => {
    const result = duplicatePlan(source, nextWeek);

    expect(result.source).toEqual({ mealPlanId: 'plan-1' });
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
      { ...nextWeek, newStartDate: '2026-02-01' },
    );

    expect(result.plan.startsOn).toBe('2026-02-01');
    expect(result.plan.endsOn).toBe('2026-02-01');
    expect(result.meals.map(i => i.plannedOn)).toEqual(['2026-02-01']);
  });

  it('shifts every meal by the same offset', () => {
    const result = duplicatePlan(source, nextWeek);

    expect(result.meals.map(i => i.plannedOn)).toEqual([
      '2026-01-12',
      '2026-01-14',
    ]);
  });

  it('keeps each meal on its day of the plan across a month boundary', () => {
    const result = duplicatePlan(source, {
      ...nextWeek,
      newStartDate: '2026-01-28',
    });

    expect(result.plan.endsOn).toBe('2026-02-03');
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
    });

    expect(result.plan.endsOn).toBe('2026-03-29');
    expect(result.meals.map(i => i.plannedOn)).toEqual([
      '2026-03-23',
      '2026-03-29',
    ]);
  });

  it('copies a plan back onto earlier dates', () => {
    const result = duplicatePlan(source, {
      ...nextWeek,
      newStartDate: '2025-12-29',
    });

    expect(result.plan.endsOn).toBe('2026-01-04');
    expect(result.meals.map(i => i.plannedOn)).toEqual([
      '2025-12-29',
      '2025-12-31',
    ]);
  });

  it('names every meal by its recipe or its own name', () => {
    const result = duplicatePlan(source, nextWeek);

    expect(result.meals.map(i => i.meal)).toEqual([
      { recipeId: 'recipe-1' },
      { customMealName: 'Leftovers' },
    ]);
  });

  // The ids the API's guide states for this plan and this meal.
  it('parents every meal to the minted plan, under the id the server gives its copy', () => {
    const result = duplicatePlan(
      { ...source, meals: [{ ...dinner!, id: 'pfh0haxfpzowht3oi213cqos' }] },
      { ...nextWeek, mintId: () => 'tz4a98xxat96iws9zmbrgj3a' },
    );

    expect(result.meals).toEqual([
      expect.objectContaining({
        mealPlanId: 'tz4a98xxat96iws9zmbrgj3a',
        id: 'meaf1e292fa767db2e59b119e8e122ca',
      }),
    ]);
  });

  it('leaves out a meal that names neither a recipe nor itself', () => {
    const unnamed = { ...dinner!, recipe: null, customMealName: null };

    const result = duplicatePlan(
      { ...source, meals: [unnamed, lunch!] },
      nextWeek,
    );

    // A meal is sent naming one or the other: there is nothing to send.
    expect(result.meals).toHaveLength(1);
    expect(result.leftOut).toEqual([{ meal: unnamed, reason: 'unnamed' }]);
  });

  it('keeps what a meal states of its servings, note and calories, and no more', () => {
    const result = duplicatePlan(
      { ...source, meals: [{ ...dinner!, calories: 640 }, lunch!] },
      nextWeek,
    );

    expect(result.meals[0]).toMatchObject({
      servings: 2,
      notes: 'double the sauce',
      calories: 640,
    });
    expect(result.meals[1]).not.toHaveProperty('servings');
    expect(result.meals[1]).not.toHaveProperty('notes');
    expect(result.meals[1]).not.toHaveProperty('calories');
  });
});
