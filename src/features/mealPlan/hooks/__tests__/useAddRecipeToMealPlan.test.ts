import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aMealPlan, noMealPlans } from '#/test-utils/builders/mealPlan';
import { aRecipe } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { useHeldRecipe } from '#entities/recipe/heldRecipes';
import { CreateMealPlanItemDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { toDateKey } from '#domain/dateKey';
import { useAddRecipeToMealPlan } from '../useAddRecipeToMealPlan';

const t = translateIn('mealPlan');

/** The device's day `offset` days from today, at `hours:minutes`. */
const dayFrom = (offset: number, hours = 12, minutes = 0): Date => {
  const today = new Date();
  return new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + offset,
    hours,
    minutes,
  );
};

const thisWeek = () =>
  aMealPlan({
    id: 'plan-1',
    startsOn: toDateKey(dayFrom(0)),
    endsOn: toDateKey(dayFrom(6)),
  });
const nextWeek = () =>
  aMealPlan({
    id: 'plan-2',
    startsOn: toDateKey(dayFrom(7)),
    endsOn: toDateKey(dayFrom(13)),
  });

/** The server queueing the meal, as the offline queue answers. */
const queueing = () =>
  new EdgeServer().answers(CreateMealPlanItemDocument, {
    createMealPlanItem: null,
  });

function onPlans(
  server: EdgeServer,
  seed: readonly Seed[],
  options?: { planId: string },
) {
  return renderHookOnDevice(
    () => ({
      ...useAddRecipeToMealPlan(options),
      // The recipe's version as the device holds it, which its next edit sends.
      recipeVersion: useHeldRecipe('r-1').recipe?.version,
    }),
    { seed: [anAccount({ id: 'user-1' }), ...seed], link: server.link },
  ).result;
}

const add = async (
  result: { current: ReturnType<typeof useAddRecipeToMealPlan> },
  date: Date,
) => {
  let added: boolean | undefined;
  await act(async () => {
    added = await result.current.addRecipeToMealPlan({
      recipeId: 'r-1',
      mealType: 'DINNER',
      date,
    });
  });
  return added;
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useAddRecipeToMealPlan', () => {
  it('adds to the plan covering today when none is picked', () => {
    const result = onPlans(new EdgeServer(), [nextWeek(), thisWeek()]);

    expect(result.current.hasPlan).toBe(true);
    expect(result.current.activePlanId).toBe('plan-1');
    expect(result.current.adding).toBe(false);
  });

  it('offers only the plans the person may edit', () => {
    const inHome = (id: string, homeId: string) =>
      aMealPlan({
        id,
        homeId,
        ownerId: 'u-ana',
        startsOn: toDateKey(dayFrom(0)),
        endsOn: toDateKey(dayFrom(6)),
      });
    const result = onPlans(new EdgeServer(), [
      aHome({ id: 'watched', role: 'GUEST' }),
      aHome({ id: 'shared', role: 'MEMBER' }),
      inHome('a-watched', 'watched'),
      inHome('b-shared', 'shared'),
    ]);

    expect(result.current.mealPlans.map(({ id }) => id)).toEqual(['b-shared']);
    expect(result.current.activePlanId).toBe('b-shared');
  });

  it('adds to the picked plan', () => {
    const result = onPlans(new EdgeServer(), [thisWeek(), nextWeek()], {
      planId: 'plan-2',
    });

    expect(result.current.activePlanId).toBe('plan-2');
  });

  // Local midnight is the previous UTC day east of UTC, and the last minute is
  // the next UTC day west of it: the picked LOCAL day is the one sent.
  it.each([
    ['its first minute', dayFrom(2, 0, 0)],
    ['its last minute', dayFrom(2, 23, 59)],
  ])(
    'creates the meal on the picked local day at %s, and says so, the recipe as held',
    async (_label, picked) => {
      const server = queueing();
      const result = onPlans(server, [
        thisWeek(),
        aRecipe({ id: 'r-1', version: 5 }),
      ]);
      expect(result.current.recipeVersion).toBe(5);

      const added = await add(result, picked);

      expect(added).toBe(true);
      expect(server.requestsFor(CreateMealPlanItemDocument)).toEqual([
        {
          input: {
            id: expect.any(String),
            mealPlanId: 'plan-1',
            meal: { recipeId: 'r-1' },
            mealType: 'DINNER',
            plannedOn: toDateKey(dayFrom(2)),
          },
        },
      ]);
      expect(toastService.success).toHaveBeenCalledWith(
        t('toasts.addedToMealPlan'),
      );
      // The meal names its recipe at version 0; the recipe keeps its own.
      expect(result.current.recipeVersion).toBe(5);
    },
  );

  it('answers false, with no success, when the create fails', async () => {
    const server = new EdgeServer().answers(CreateMealPlanItemDocument, {
      createMealPlanItem: { __typename: 'ForbiddenError', code: 'FORBIDDEN' },
    });
    const result = onPlans(server, [thisWeek()]);

    const added = await add(result, dayFrom(2));

    expect(added).toBe(false);
    expect(toastService.success).not.toHaveBeenCalled();
  });

  it('says there is no plan when the device holds none, sending nothing', async () => {
    const server = new EdgeServer();
    const result = onPlans(server, [noMealPlans]);

    expect(result.current.hasPlan).toBe(false);

    const added = await add(result, dayFrom(2));

    expect(added).toBe(false);
    expect(server.requestsFor(CreateMealPlanItemDocument)).toEqual([]);
    expect(toastService.error).toHaveBeenCalledWith(
      t('errors.noActiveMealPlan'),
    );
  });
});
