import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { MealPlanFiguresDocument } from '../useMealPlanFigures.generated';
import { useMealPlanFigures } from '../useMealPlanFigures';

/** `plan-1` holding the meals named, as the server's copy lands. */
const planWith = (...mealIds: string[]) =>
  aMealPlan({
    id: 'plan-1',
    meals: mealIds.map(id => aPlannedMeal({ id })),
  });

const figuresOf = (server: EdgeServer, seed: readonly Seed[] = []) =>
  renderHookOnDevice(() => useMealPlanFigures('plan-1'), {
    seed,
    link: server.link,
  }).result;

const answering = () =>
  new EdgeServer().answers(MealPlanFiguresDocument, {
    mealPlan: {
      id: 'plan-1',
      mealPlanItemsConnection: { pageInfo: { hasNextPage: false } },
    },
  });

describe('useMealPlanFigures', () => {
  it('asks nothing before the device holds the plan', async () => {
    const server = answering();

    figuresOf(server);
    await act(async () => undefined);

    expect(server.requestsFor(MealPlanFiguresDocument)).toEqual([]);
  });

  it('asks again when the server adds a meal to the plan', async () => {
    const server = answering();
    figuresOf(server, [planWith('mpi-1')]);
    await server.answered(MealPlanFiguresDocument);

    act(() => {
      seedDevice(planWith('mpi-1', 'mpi-2'));
    });
    await server.answered(MealPlanFiguresDocument, 2);

    expect(server.requestsFor(MealPlanFiguresDocument)).toHaveLength(2);
  });

  // Four meals a day for a month, past the server's largest page.
  it('holds the figures of every meal of a full month, and asks for them all again when one changes', async () => {
    const meals = Array.from({ length: 124 }, (_, index) => `mpi-${index + 1}`);
    let cooked: string | null = null;
    const server = new EdgeServer().answersFrom(
      MealPlanFiguresDocument,
      ({ after }) => ({
        mealPlan: {
          id: 'plan-1',
          mealPlanItemsConnection: {
            edges: (after ? meals.slice(100) : meals.slice(0, 100)).map(id => ({
              node: {
                id,
                nutrition: { calories: 520 },
                usedPantryItems:
                  id === cooked ? [{ pantryItemId: 'pi-1' }] : [],
              },
            })),
            pageInfo: after
              ? { hasNextPage: false, endCursor: 'end' }
              : { hasNextPage: true, endCursor: 'page-1' },
          },
        },
      }),
    );
    const figures = figuresOf(server, [planWith(...meals)]);
    await server.answered(MealPlanFiguresDocument, 2);

    expect(figures.current.servingNutrition('mpi-1')?.calories).toBe(520);
    expect(figures.current.servingNutrition('mpi-124')?.calories).toBe(520);
    expect(figures.current.drewFromPantry('mpi-124')).toBe(false);

    cooked = 'mpi-124';
    act(() => {
      seedDevice(planWith(...meals));
    });
    await server.answered(MealPlanFiguresDocument, 4);

    expect(figures.current.drewFromPantry('mpi-124')).toBe(true);
    expect(
      server.requestsFor(MealPlanFiguresDocument).map(({ after }) => after),
    ).toEqual([undefined, 'page-1', undefined, 'page-1']);
  });

  it("hands back the server's figures in the app's terms, and what the plan's meals and goals make of them", async () => {
    const server = new EdgeServer().answers(MealPlanFiguresDocument, {
      mealPlan: {
        id: 'plan-1',
        actualCost: { amount: '42.5', currencyCode: 'EUR' },
        generatedShoppingListsConnection: { edges: [{ node: { id: 'sl-1' } }] },
        mealPlanItemsConnection: {
          edges: [
            {
              node: {
                id: 'mpi-1',
                nutrition: {
                  calories: 520,
                  proteinGrams: 20,
                  carbsGrams: 60,
                  fatGrams: null,
                },
                usedPantryItems: [
                  {
                    pantryItemId: 'pi-1',
                    quantityUsed: { value: 1, unitId: 'unit-pc' },
                  },
                ],
              },
            },
            {
              node: {
                id: 'mpi-2',
                nutrition: {
                  calories: null,
                  proteinGrams: null,
                  carbsGrams: null,
                  fatGrams: null,
                },
                usedPantryItems: [],
              },
            },
          ],
        },
      },
    });
    const figures = figuresOf(server, [
      anAccount({
        id: 'user-1',
        dietaryProfile: { id: 'dp-1', calorieTarget: 2000, proteinTarget: 80 },
      }),
      aMealPlan({
        id: 'plan-1',
        dietaryProfileId: 'dp-1',
        meals: [aPlannedMeal({ id: 'mpi-1' }), aPlannedMeal({ id: 'mpi-2' })],
      }),
    ]);
    await server.answered(MealPlanFiguresDocument);

    expect(figures.current.nutritionSummary).toEqual({
      dailyAverage: { calories: 520, protein: 20, carbs: 60, fat: null },
      totalMeals: 2,
      mealsWithNutrition: 1,
      coveragePercentage: 50,
    });
    expect(figures.current.goals).toEqual({
      calories: 2000,
      protein: 80,
      carbs: null,
      fat: null,
    });
    expect(figures.current.goalProgress?.nutrients).toMatchObject({
      calories: { target: 2000, current: 520 },
      protein: { target: 80, current: 20 },
    });
    expect(figures.current.actualCost).toEqual({
      amount: 42.5,
      currencyCode: 'EUR',
    });
    expect(figures.current.generatedListIds).toEqual(['sl-1']);
    expect(figures.current.drewFromPantry('mpi-1')).toBe(true);
    expect(figures.current.drewFromPantry('mpi-2')).toBe(false);
    expect(figures.current.servingNutrition('mpi-1')).toEqual({
      calories: 520,
      protein: 20,
      carbs: 60,
      fat: null,
    });
    expect(figures.current.servingNutrition('mpi-unheld')).toBeNull();
  });
});
