/**
 * The warm holds what a host's screens read online, so a tab never opened
 * online still works offline. It must not fire while offline, where the
 * request is doomed, and a failed warm runs again when the API comes back.
 */
import {
  renderHookWithApollo,
  recordMock,
} from '#/test-utils/apolloMockProvider';
import {
  useOfflineTabPreloading,
  type WarmTarget,
} from '#bootstrap/useOfflineTabPreloading';
import { makeCache } from '#apollo/cache';
import { addDaysToKey, todayKey } from '#utils/dateUtils';
import { MOBILE_WARM_TARGETS } from '#app/mobileWarmTargets';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  landPlans,
  planRow,
  recipeDinner,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { GetRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';

let mockIsOnline = true;
let mockApiReachable: boolean | null = true;
let mockReady = true;
jest.mock('#store/useAppStore', () => ({
  useIsPantryQueryComplete: () => mockReady,
  useAppStore: (selector: (s: unknown) => unknown) =>
    selector({
      hasInitializedHomeData: mockReady,
      isOnline: mockIsOnline,
      apiReachable: mockApiReachable,
    }),
}));

jest.mock('#services/errorService');

/** A host target that counts its runs, failing the first `failures` of them. */
const countingTarget = (failures = 0) => {
  let runs = 0;
  const targets: WarmTarget[] = [
    {
      name: 'counted',
      warm: async () => {
        runs += 1;
        if (runs <= failures) throw new Error('the API blinked');
      },
    },
  ];
  return { targets, runs: () => runs };
};

describe('useOfflineTabPreloading', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockIsOnline = true;
    mockApiReachable = true;
    mockReady = true;
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('runs each host target once the first paint has its data', async () => {
    const counted = countingTarget();

    renderHookWithApollo(() => useOfflineTabPreloading(counted.targets));
    await jest.runAllTimersAsync();

    expect(counted.runs()).toBe(1);
  });

  it.each([
    ['no connection', false, null],
    ['the API down on working Wi-Fi', true, false],
  ])('runs nothing with %s', async (_cause, isOnline, reachable) => {
    mockIsOnline = isOnline;
    mockApiReachable = reachable;
    const counted = countingTarget();

    renderHookWithApollo(() => useOfflineTabPreloading(counted.targets));
    await jest.runAllTimersAsync();

    expect(counted.runs()).toBe(0);
  });

  it('waits for first-paint data before warming', async () => {
    mockReady = false;
    const counted = countingTarget();

    renderHookWithApollo(() => useOfflineTabPreloading(counted.targets));
    await jest.runAllTimersAsync();

    expect(counted.runs()).toBe(0);
  });

  it('warms once per session, not on every render', async () => {
    const counted = countingTarget();

    const { rerender } = renderHookWithApollo(() =>
      useOfflineTabPreloading(counted.targets),
    );
    await jest.runAllTimersAsync();
    rerender({});
    await jest.runAllTimersAsync();

    expect(counted.runs()).toBe(1);
  });

  it('runs again when the API comes back after a warm that failed', async () => {
    const counted = countingTarget(1);

    const { rerender } = renderHookWithApollo(() =>
      useOfflineTabPreloading(counted.targets),
    );
    await jest.runAllTimersAsync();
    expect(counted.runs()).toBe(1);

    mockApiReachable = false;
    rerender({});
    mockApiReachable = true;
    rerender({});
    await jest.runAllTimersAsync();

    expect(counted.runs()).toBe(2);
  });

  it('still warms when an outage cancelled it before it ran', async () => {
    const counted = countingTarget();

    const { rerender } = renderHookWithApollo(() =>
      useOfflineTabPreloading(counted.targets),
    );
    mockApiReachable = false;
    rerender({});
    await jest.runAllTimersAsync();
    expect(counted.runs()).toBe(0);

    mockApiReachable = true;
    rerender({});
    await jest.runAllTimersAsync();

    expect(counted.runs()).toBe(1);
  });

  describe('the recipes the plans name', () => {
    const HOST = MOBILE_WARM_TARGETS;
    const today = todayKey();
    const planOf = (id: string, fromDay: number, toDay: number) =>
      planRow({
        id,
        startDate: addDaysToKey(today, fromDay),
        endDate: addDaysToKey(today, toDay),
      });
    const mealOn = (planId: string, day: number, recipeId: string) =>
      recipeDinner({
        id: `meal-${recipeId}`,
        mealPlanId: planId,
        date: addDaysToKey(today, day),
        recipe: { __typename: 'Recipe', version: 1, id: recipeId },
      });
    const recipeAnswers = () =>
      recordMock(GetRecipeDocument, {
        dataFor: vars => ({ recipe: { id: String(vars.id) } }),
      });

    beforeEach(() => {
      openReplicaForSeeds();
    });
    afterEach(() => {
      dropReplicaForSeeds();
    });

    it('holds the coming week of the plan covering today and the next, soonest first, up to the cap', async () => {
      const cache = makeCache();
      landPlans(
        [planOf('now', -1, 3), planOf('next', 4, 30), planOf('over', -30, -20)],
        [
          mealOn('now', -1, 'yesterday'),
          mealOn('over', -25, 'past-plan'),
          mealOn('next', 8, 'next-week'),
          ...Array.from({ length: 20 }, (_, index) =>
            mealOn(index < 4 ? 'now' : 'next', index % 7, `r-${index}`),
          ),
        ],
      );
      const recipe = recipeAnswers();

      renderHookWithApollo(() => useOfflineTabPreloading(HOST), {
        cache,
        operationMocks: [recipe.mock],
      });
      await drainTimers();

      const asked = recipe.fired.map(vars => vars.id);
      expect(asked).toHaveLength(14);
      expect(asked).toEqual(expect.arrayContaining(['r-0', 'r-7', 'r-14']));
      expect(asked).not.toContain('yesterday');
      expect(asked).not.toContain('past-plan');
      expect(asked).not.toContain('next-week');
      expect(
        cache.readQuery({
          query: GetRecipeDocument,
          variables: {
            id: 'r-0',
            ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
          },
        }),
      ).not.toBeNull();
    });

    it('sends nothing for a recipe a launch already holds', async () => {
      const cache = makeCache();
      landPlans([planOf('now', -1, 3)], [mealOn('now', 0, 'r-1')]);
      const recipe = recipeAnswers();
      const warm = () =>
        renderHookWithApollo(() => useOfflineTabPreloading(HOST), {
          cache,
          operationMocks: [recipe.mock],
        });

      warm();
      await drainTimers();
      expect(recipe.fired).toHaveLength(1);

      warm();
      await drainTimers();

      expect(recipe.fired).toHaveLength(1);
    });
  });
});
