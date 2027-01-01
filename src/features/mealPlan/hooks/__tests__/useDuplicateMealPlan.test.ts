import { useState } from 'react';
import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { aRecipe } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { drainQueue } from '#/test-utils/builders/deviceClient';
import { aFeedSnapshot } from '#/test-utils/builders/feed';
import type { Seed } from '#/test-utils/builders/seed';
import { addDaysToKey } from '#domain/dateKey';
import {
  useHeldMealPlan,
  useMealsOnDays,
  usePlannedMeals,
} from '#entities/mealPlan/mealPlanData';
import {
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
  DeleteMealPlanItemDocument,
  UpdateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { MealPlanFeedSnapshotDocument } from '#features/mealPlan/offline/mealPlanFeed.generated';
import { MarkRecipeAsCookedDocument } from '#features/recipes/graphql/recipe.generated';
import { useRecipeCookingActions } from '#features/recipes/hooks/useRecipeCookingActions';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { copiedMealId } from '#features/mealPlan/utils/copiedMealId';
import { useDuplicateMealPlan } from '../useDuplicateMealPlan';
import { useMealPlanItemActions } from '../useMealPlanItemActions';

const t = translateIn('mealPlan');

/**
 * A duplicate is one create naming the plan it copies, whose meals the server
 * reads for itself, so these assert on what the device shows and what the
 * server received. Every day is a `LocalDate` key.
 */

/** `plan-1`, a week: a recipe dinner on its first day, leftovers for lunch on its third. */
const thisWeek = aMealPlan({
  id: 'plan-1',
  meals: [
    aPlannedMeal({
      id: 'mpi-1',
      recipe: { id: 'recipe-1' },
      customMealName: null,
    }),
    aPlannedMeal({ id: 'mpi-2', plannedOn: '2026-01-07', mealType: 'LUNCH' }),
  ],
});

const nextWeek = {
  mealPlanId: 'plan-1',
  newName: 'Week Two',
  newStartDate: '2026-01-12',
};

/** The account's device, holding the recipe the plans name. */
const theDevice = (
  server: EdgeServer,
  seed: readonly Seed[],
  { realLinks = false, feed = false } = {},
) => ({
  seed: [
    anAccount({ id: 'user-1' }),
    aRecipe({ id: 'recipe-1', name: 'Harira' }),
    ...seed,
  ],
  link: server.link,
  realLinks,
  feed,
});

/** The duplicate, the writes on a plan's meals, and the plan `show` names. */
function onPlans(
  server: EdgeServer,
  seed: readonly Seed[] = [],
  options?: Parameters<typeof theDevice>[2],
) {
  return renderHookOnDevice(() => {
    const [shown, show] = useState<string | null>(null);
    const plan = useHeldMealPlan(shown).plan;
    return {
      show,
      plan: plan && {
        name: plan.name,
        startsOn: plan.startsOn,
        endsOn: plan.endsOn,
      },
      meals: usePlannedMeals(shown).map(meal => meal.id),
      days: usePlannedMeals(shown).map(meal => meal.plannedOn),
      calories: usePlannedMeals(shown).map(meal => meal.calories),
      ...useMealPlanItemActions(),
      ...useDuplicateMealPlan(),
    };
  }, theDevice(server, seed, options)).result;
}
type Plans = ReturnType<typeof onPlans>;

const goOffline = () =>
  act(() => {
    useStore.setState({ isOnline: false, apiReachable: null });
  });

const goOnline = () =>
  act(() => {
    useStore.setState({ isOnline: true, apiReachable: true });
  });

const reconnect = async () => {
  goOnline();
  await queueDrained();
};

/** Duplicates `plan-1` and shows the copy; its id, null when none was made. */
const duplicated = (plans: Plans, onto = nextWeek) =>
  act(() => plans.current.duplicatePlan(onto));

/** The server queueing every create, as the offline queue answers. */
const queueing = () =>
  new EdgeServer().answers(CreateMealPlanDocument, { createMealPlan: null });

/** The server making each plan asked for, without its copies of `gone`'s meals. */
const takingPlans = (gone: readonly string[] = []) =>
  new EdgeServer().answersFrom(CreateMealPlanDocument, ({ input }) => {
    const { id, name, startsOn, endsOn } = isRecord(input) ? input : {};
    return {
      createMealPlan: {
        __typename: 'CreateMealPlanPayload',
        converged: false,
        mealPlan: {
          id: String(id),
          name: String(name),
          startsOn: String(startsOn),
          endsOn: String(endsOn),
          version: 1,
          user: { id: 'user-1' },
        },
        uncopiedMeals: gone.map(sourceId => ({
          mealPlanItemId: copiedMealId(String(id), sourceId),
          failure: { code: 'NOT_FOUND', issues: [] },
        })),
      },
    };
  });

/** The server's answer to a meal's delete. */
const deleting = ({
  input,
}: Record<string, unknown>): AnswerOf<typeof DeleteMealPlanItemDocument> => ({
  deleteMealPlanItem: {
    __typename: 'DeleteMealPlanItemPayload',
    mealPlanItem: { id: isRecord(input) ? String(input.id) : '' },
  },
});

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('duplicating a meal plan', () => {
  it('refuses when the device does not hold the source plan, saying so and sending nothing', async () => {
    const server = queueing();
    const plans = onPlans(server);
    expect(plans.current.loading).toBe(false);

    expect(await duplicated(plans)).toBeNull();
    expect(server.requestsFor(CreateMealPlanDocument)).toEqual([]);
    expect(toastService.error).toHaveBeenCalledWith(t('mealPlan.needsThePlan'));
  });

  it.each([
    ['while it waits offline', queueing],
    ['once the server has it', takingPlans],
  ])(
    'sends one create for a month of meals, and holds the copy with each on its day, %s',
    async (_when, serverOf) => {
      const days = Array.from({ length: 31 }, (_, day) => day);
      const month = aMealPlan({
        id: 'plan-1',
        description: 'A month of food',
        planType: 'MONTHLY',
        startsOn: '2026-01-01',
        endsOn: '2026-01-31',
        servings: 4,
        budget: { amount: 90, currencyCode: 'USD' },
        homeId: 'home-1',
        meals: days.flatMap(day =>
          (['BREAKFAST', 'LUNCH', 'SNACK', 'DINNER'] as const).map(mealType =>
            aPlannedMeal({
              id: `mpi-${day}-${mealType}`,
              plannedOn: addDaysToKey('2026-01-01', day),
              mealType,
            }),
          ),
        ),
      });
      const server = serverOf();
      const plans = onPlans(server, [month]);

      const copy = await duplicated(plans, {
        mealPlanId: 'plan-1',
        newName: 'February',
        newStartDate: '2026-02-01',
      });
      act(() => plans.current.show(copy?.mealPlanId ?? null));

      expect(copy?.mealCount).toBe(124);
      expect(server.received).toHaveLength(1);
      expect(server.requestsFor(CreateMealPlanDocument)).toEqual([
        {
          input: {
            id: copy?.mealPlanId,
            name: 'February',
            startsOn: '2026-02-01',
            endsOn: '2026-03-03',
            planType: 'MONTHLY',
            description: 'A month of food',
            servings: 4,
            budgetAmount: { amount: '90', currencyCode: 'USD' },
            homeId: 'home-1',
            copyMealsFrom: { mealPlanId: 'plan-1' },
          },
        },
      ]);
      expect(plans.current.plan).toEqual({
        name: 'February',
        startsOn: '2026-02-01',
        endsOn: '2026-03-03',
      });
      expect(plans.current.days).toEqual(
        days.flatMap(day =>
          Array.from({ length: 4 }, () => addDaysToKey('2026-02-01', day)),
        ),
      );
    },
  );

  it.each([
    ['as it is made', false],
    ['once it is sent, made offline', true],
  ])(
    'takes a meal the server left out off the copy, saying which and why, %s',
    async (_when, offline) => {
      const plans = onPlans(takingPlans(['mpi-1']), [thisWeek], {
        realLinks: true,
      });
      if (offline) goOffline();

      const copy = await duplicated(plans);
      act(() => plans.current.show(copy?.mealPlanId ?? null));
      const leftOut = t('leftOutMeals.recipeGone', {
        count: 1,
        names: 'Harira',
      });
      if (offline) {
        expect(plans.current.meals).toHaveLength(2);
        expect(toastService.info).not.toHaveBeenCalled();
        await reconnect();
      }

      expect(plans.current.meals).toEqual([
        copiedMealId(copy?.mealPlanId ?? '', 'mpi-2'),
      ]);
      expect(toastService.success).toHaveBeenCalledWith(
        t('toasts.mealPlanDuplicated'),
      );
      expect(jest.mocked(toastService.info).mock.calls).toEqual([
        [
          offline
            ? t('leftOutMeals.of', { name: 'Week Two', leftOut })
            : leftOut,
        ],
      ]);
    },
  );

  it('holds nothing of a copy the server refuses, and claims no success', async () => {
    const server = new EdgeServer().answers(CreateMealPlanDocument, {
      createMealPlan: {
        __typename: 'NotFoundError',
        code: 'NOT_FOUND',
        message: 'raw server English',
      },
    });
    const plans = onPlans(server, [thisWeek]);

    expect(await duplicated(plans)).toBeNull();
    const [sent] = server.requestsFor(CreateMealPlanDocument);
    act(() =>
      plans.current.show(isRecord(sent?.input) ? String(sent.input.id) : null),
    );

    expect(plans.current.plan).toBeNull();
    expect(plans.current.meals).toEqual([]);
    expect(toastService.success).not.toHaveBeenCalled();
  });

  it('copies the plan as it was left offline, and keeps what was changed on the copy', async () => {
    const server = takingPlans()
      .answersFrom(DeleteMealPlanItemDocument, deleting)
      .answers(CreateMealPlanItemDocument, { createMealPlanItem: null });
    const plans = onPlans(server, [thisWeek], { realLinks: true });
    goOffline();

    await act(() =>
      plans.current.createItem({
        mealPlanId: 'plan-1',
        meal: { customMealName: 'Tacos' },
        mealType: 'DINNER',
        plannedOn: '2026-01-09',
      }),
    );
    const copy = await duplicated(plans);
    const planId = copy?.mealPlanId ?? '';
    act(() => plans.current.show(planId));
    expect(plans.current.days).toEqual([
      '2026-01-12',
      '2026-01-14',
      '2026-01-16',
    ]);
    await act(() => plans.current.deleteItem(copiedMealId(planId, 'mpi-1')));
    await act(() => plans.current.deleteItem('mpi-2'));

    await reconnect();

    // The meal added first reaches the plan before it is copied, and the one
    // taken off it after the copy is still there to be copied.
    expect(server.received.map(({ operation }) => operation)).toEqual([
      'CreateMealPlanItem',
      'CreateMealPlan',
      'DeleteMealPlanItem',
      'DeleteMealPlanItem',
    ]);
    expect(plans.current.days).toEqual(['2026-01-14', '2026-01-16']);
  });

  const copying = ({ current }: Plans) => current.duplicatePlan(nextWeek);
  const removing = ({ current }: Plans) => current.deleteItem('mpi-2');

  it.each([
    [
      'a copy waits for a change to its plan',
      [DeleteMealPlanItemDocument, removing],
      [CreateMealPlanDocument, copying],
    ],
    [
      'a change to a plan waits for its copy',
      [CreateMealPlanDocument, copying],
      [DeleteMealPlanItemDocument, removing],
    ],
    [
      'a copied meal is ticked after its copy',
      [CreateMealPlanDocument, copying],
      [
        UpdateMealPlanItemDocument,
        ({ current }: Plans, planId: string) =>
          current.toggleCompleted(copiedMealId(planId, 'mpi-1')),
      ],
    ],
  ] as const)(
    '%s still on its way',
    async (_does, [first, start], [second, follow]) => {
      const server = takingPlans()
        .answersFrom(DeleteMealPlanItemDocument, deleting)
        .holds(first);
      const plans = onPlans(server, [thisWeek], { realLinks: true });

      act(() => {
        void start(plans);
      });
      await server.receives(first);
      const [sent] = server.requestsFor(first);
      act(() => {
        void follow(plans, isRecord(sent?.input) ? String(sent.input.id) : '');
      });
      await act(async () => undefined);
      expect(server.requestsFor(second)).toEqual([]);

      await server.release(first);
      await server.receives(second);

      expect(server.requestsFor(second)).toHaveLength(1);
    },
  );

  it.each([
    ['still on its way', false],
    ['made with no connection', true],
  ])('cooks a copied meal after its copy, %s', async (_when, offline) => {
    const server = takingPlans()
      .answersFrom(MarkRecipeAsCookedDocument, ({ input }) => ({
        markRecipeAsCooked: {
          __typename: 'MarkRecipeAsCookedPayload',
          converged: false,
          recipe: { id: 'recipe-1' },
          skippedIngredients: [],
          cookingLog: { id: isRecord(input) ? String(input.id) : '' },
          mealPlanItem: null,
        },
      }))
      .holds(CreateMealPlanDocument);
    const { result: cooking } = renderHookOnDevice(() => {
      const [plannedMeal] = useMealsOnDays({
        startsOn: nextWeek.newStartDate,
        endsOn: nextWeek.newStartDate,
      });
      const { recordOnly } = useRecipeCookingActions({
        recipeId: 'recipe-1',
        servings: 4,
        startedFrom: 'plan',
        pantry: { homeId: null, pantryId: null },
        plannedMeal,
      });
      return { plannedMeal, recordOnly, ...useDuplicateMealPlan() };
    }, theDevice(server, [thisWeek], { realLinks: true }));
    if (offline) goOffline();

    const saves: Promise<unknown>[] = [];
    await act(async () => {
      saves.push(cooking.current.duplicatePlan(nextWeek));
    });
    const { id: mealId } = cooking.current.plannedMeal ?? {};
    await act(async () => {
      saves.push(cooking.current.recordOnly({ servings: 4 }));
    });
    if (offline) {
      goOnline();
      act(() => {
        void drainQueue();
      });
    }
    await server.receives(CreateMealPlanDocument);
    await act(async () => undefined);
    expect(server.requestsFor(MarkRecipeAsCookedDocument)).toEqual([]);

    await server.release(CreateMealPlanDocument);
    await server.receives(MarkRecipeAsCookedDocument);
    await act(() => Promise.all(saves));
    await queueDrained();

    const [copy] = server.requestsFor(CreateMealPlanDocument);
    const planId = isRecord(copy?.input) ? String(copy.input.id) : '';
    expect(mealId).toBe(copiedMealId(planId, 'mpi-1'));
    expect(server.requestsFor(MarkRecipeAsCookedDocument)).toMatchObject([
      { input: { mealPlanItemId: mealId, mealPlanItemVersion: 1 } },
    ]);
  });

  it('shows each meal as the server made it, once read', async () => {
    const server = takingPlans();
    server.answersFrom(MealPlanFeedSnapshotDocument, () => ({
      syncSnapshots: {
        endCursor: null,
        hasMore: false,
        scopes: server.requestsFor(CreateMealPlanDocument).map(({ input }) => {
          const planId = isRecord(input) ? String(input.id) : '';
          return {
            ...aFeedSnapshot([
              {
                __typename: 'MealPlan',
                id: planId,
                version: 1,
                user: { id: 'user-1' },
              },
              {
                __typename: 'MealPlanItem',
                id: copiedMealId(planId, 'mpi-1'),
                mealPlanId: planId,
                version: 1,
                calories: 640,
              },
            ]),
            id: planId,
          };
        }),
      },
    }));
    const plans = onPlans(server, [thisWeek], { feed: true });

    const copy = await duplicated(plans);
    act(() => plans.current.show(copy?.mealPlanId ?? null));
    await server.answered(MealPlanFeedSnapshotDocument);

    expect(plans.current.calories).toEqual([640]);
  });
});
