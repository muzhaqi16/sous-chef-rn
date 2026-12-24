import { act } from '@testing-library/react-native';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  useHeldMealPlan,
  usePlannedMeals,
} from '#entities/mealPlan/mealPlanData';
import {
  UpdateMealPlanDocument,
  UpdateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { getVersionConflictMessage } from '#apollo/utils/versionConflict';
import { usePlannedMealCompletion, useUpdateMealPlan } from '../mealPlanWrites';

const t = translateIn('mealPlan');

const plan = () => aMealPlan({ id: 'plan-1' });

/** A recipe dinner on the plan, open. */
const pasta = () =>
  aMealPlan({
    id: 'plan-1',
    meals: [
      aPlannedMeal({
        id: 'mpi-1',
        recipe: { id: 'recipe-1' },
        customMealName: null,
      }),
    ],
  });

/** The plan's linked profile as the device shows it, and its settings write. */
function onPlan(server: EdgeServer, seed: readonly Seed[] = [plan()]) {
  return renderHookOnDevice(
    () => ({
      profileId: useHeldMealPlan('plan-1').plan?.dietaryProfileId,
      ...useUpdateMealPlan(),
    }),
    { seed, link: server.link },
  ).result;
}

/** The plan's completed meals as the device shows them, and the completion. */
function onMeals(
  server: EdgeServer,
  seed: readonly Seed[] = [pasta()],
  realLinks = false,
) {
  return renderHookOnDevice(
    () => ({
      done: usePlannedMeals('plan-1')
        .filter(meal => meal.isCompleted)
        .map(meal => meal.id),
      ...usePlannedMealCompletion(),
    }),
    { seed, link: server.link, realLinks },
  ).result;
}

const sent = (server: EdgeServer) =>
  server.requestsFor(UpdateMealPlanDocument).map(({ input }) => input);

const completions = (server: EdgeServer) =>
  server.requestsFor(UpdateMealPlanItemDocument).map(({ input }) => input);

/** The server completing the meal, at version 4. */
const completing = () =>
  new EdgeServer().answers(UpdateMealPlanItemDocument, {
    updateMealPlanItem: {
      __typename: 'UpdateMealPlanItemPayload',
      mealPlanItem: {
        id: 'mpi-1',
        mealPlanId: 'plan-1',
        isCompleted: true,
        version: 4,
      },
      mealPlan: null,
    },
  });

beforeEach(() => {
  jest.clearAllMocks();
});

describe("a plan's settings", () => {
  it('link a profile at once, sent at the version the device holds as it sends', async () => {
    const server = new EdgeServer().answers(UpdateMealPlanDocument, {
      updateMealPlan: null,
    });
    const settings = onPlan(server);
    // Landed again: the server's second copy.
    act(() => {
      seedDevice(plan());
    });

    let stands: boolean | undefined;
    await act(async () => {
      stands = await settings.current.updatePlan('plan-1', {
        dietaryProfileId: 'profile-1',
      });
    });

    expect(stands).toBe(true);
    expect(sent(server)).toEqual([
      { id: 'plan-1', version: 2, dietaryProfileId: 'profile-1' },
    ]);
    expect(settings.current.profileId).toBe('profile-1');
  });

  it('show what the server answered, and send at its version next', async () => {
    const server = new EdgeServer().answers(UpdateMealPlanDocument, {
      updateMealPlan: {
        __typename: 'UpdateMealPlanPayload',
        mealPlan: {
          id: 'plan-1',
          dietaryProfile: { id: 'profile-2' },
          version: 4,
        },
      },
    });
    const settings = onPlan(server);

    await act(async () => {
      await settings.current.updatePlan('plan-1', {
        dietaryProfileId: 'profile-1',
      });
    });
    expect(settings.current.profileId).toBe('profile-2');
    await act(async () => {
      await settings.current.updatePlan('plan-1', { dietaryProfileId: null });
    });

    expect(sent(server)).toEqual([
      { id: 'plan-1', version: 1, dietaryProfileId: 'profile-1' },
      { id: 'plan-1', version: 4, dietaryProfileId: null },
    ]);
  });

  // Another member changed the plan since it was read: the feed brings theirs.
  it.each([
    [
      'a version conflict, saying it changed elsewhere',
      () =>
        new EdgeServer().answers(UpdateMealPlanDocument, {
          updateMealPlan: {
            __typename: 'ConflictError',
            code: 'VERSION_CONFLICT',
            message: 'raw server English',
          },
        }),
      [t('errors.changedElsewhereTitle'), getVersionConflictMessage()],
    ],
    [
      'a version conflict refused outright, saying it changed elsewhere',
      () =>
        new EdgeServer().fails(
          UpdateMealPlanDocument,
          aRefusal('VERSION_CONFLICT'),
        ),
      [t('errors.changedElsewhereTitle'), getVersionConflictMessage()],
    ],
    [
      'any other refusal',
      () =>
        new EdgeServer().answers(UpdateMealPlanDocument, {
          updateMealPlan: {
            __typename: 'ForbiddenError',
            code: 'FORBIDDEN',
            message: 'raw server English',
          },
        }),
      [expect.any(String), expect.any(String)],
    ],
  ])('put the plan back on %s', async (_label, refusing, alert) => {
    const settings = onPlan(refusing());

    let stands: boolean | undefined;
    await act(async () => {
      stands = await settings.current.updatePlan('plan-1', {
        dietaryProfileId: 'profile-1',
      });
    });

    expect(stands).toBe(false);
    expect(settings.current.profileId).toBeNull();
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).toHaveBeenCalledWith(...alert);
  });

  it('say so for a plan the device does not hold, sending nothing', async () => {
    const server = new EdgeServer();
    const settings = onPlan(server, []);

    let stands: boolean | undefined;
    await act(async () => {
      stands = await settings.current.updatePlan('plan-1', {
        dietaryProfileId: 'profile-1',
      });
    });

    expect(stands).toBe(false);
    expect(sent(server)).toEqual([]);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.saveFailed'),
    );
  });
});

describe("a meal's completion", () => {
  it('completes at the version the device holds as it sends, and reopens at the one the answer gave', async () => {
    const server = completing();
    const meals = onMeals(server);
    // Landed again: the server's second copy.
    act(() => {
      seedDevice(pasta());
    });

    const outcomes: unknown[] = [];
    await act(async () => {
      outcomes.push(await meals.current.toggleCompletion('mpi-1'));
    });
    expect(meals.current.done).toEqual(['mpi-1']);
    await act(async () => {
      outcomes.push(
        await meals.current.toggleCompletion('mpi-1', { servings: 2 }),
      );
    });

    // A reopening states nothing cooked.
    expect(completions(server)).toEqual([
      {
        id: 'mpi-1',
        version: 2,
        isCompleted: true,
        completedAt: expect.any(String),
      },
      { id: 'mpi-1', version: 4, isCompleted: false, completedAt: null },
    ]);
    expect(outcomes).toEqual([
      { completed: true, queued: false, deducts: false },
      { completed: false, queued: false, deducts: false },
    ]);
  });

  it('states what was cooked beside a completion, the pantry drawn for its recipe', async () => {
    const server = completing();
    const meals = onMeals(server);

    let outcome: unknown;
    await act(async () => {
      outcome = await meals.current.toggleCompletion('mpi-1', {
        shouldDeductFromPantry: true,
        servings: 3,
        notes: 'extra garlic',
      });
    });

    expect(completions(server)).toEqual([
      {
        id: 'mpi-1',
        version: 1,
        isCompleted: true,
        completedAt: expect.any(String),
        shouldDeductFromPantry: true,
        servings: 3,
        notes: 'extra garlic',
      },
    ]);
    expect(outcome).toEqual({ completed: true, queued: false, deducts: true });
  });

  it('completes on the phone without an account, with nothing drawn or waiting', async () => {
    const server = new EdgeServer();
    const meals = onMeals(server, [aDeviceProfile(), pasta()], true);

    let outcome: unknown;
    await act(async () => {
      outcome = await meals.current.toggleCompletion('mpi-1', {
        shouldDeductFromPantry: true,
      });
    });

    expect(outcome).toEqual({ completed: true, queued: false, deducts: false });
    expect(meals.current.done).toEqual(['mpi-1']);
    expect(completions(server)).toEqual([]);
  });

  // Another member changed the meal since it was read: the feed brings theirs.
  it.each([
    [
      'a version conflict, saying it changed elsewhere',
      () =>
        new EdgeServer().answers(UpdateMealPlanItemDocument, {
          updateMealPlanItem: {
            __typename: 'ConflictError',
            code: 'VERSION_CONFLICT',
            message: 'raw server English',
          },
        }),
      getVersionConflictMessage(),
    ],
    [
      'a version conflict refused outright, saying it changed elsewhere',
      () =>
        new EdgeServer().fails(
          UpdateMealPlanItemDocument,
          aRefusal('VERSION_CONFLICT'),
        ),
      getVersionConflictMessage(),
    ],
    [
      'any other refusal',
      () =>
        new EdgeServer().answers(UpdateMealPlanItemDocument, {
          updateMealPlanItem: {
            __typename: 'ForbiddenError',
            code: 'FORBIDDEN',
            message: 'raw server English',
          },
        }),
      expect.any(String),
    ],
  ])('puts the meal back on %s', async (_label, refusing, toast) => {
    const meals = onMeals(refusing());

    let outcome: unknown;
    await act(async () => {
      outcome = await meals.current.toggleCompletion('mpi-1');
    });

    expect(outcome).toBeNull();
    expect(meals.current.done).toEqual([]);
    expect(toastService.error).toHaveBeenCalledTimes(1);
    expect(toastService.error).toHaveBeenCalledWith(toast);
  });

  it('says so for a meal the device does not hold, sending nothing', async () => {
    const server = new EdgeServer();
    const meals = onMeals(server, [plan()]);

    let outcome: unknown;
    await act(async () => {
      outcome = await meals.current.toggleCompletion('mpi-1');
    });

    expect(outcome).toBeNull();
    expect(completions(server)).toEqual([]);
    expect(toastService.error).toHaveBeenCalledWith(
      t('toasts.mealUpdateFailed'),
    );
  });
});
