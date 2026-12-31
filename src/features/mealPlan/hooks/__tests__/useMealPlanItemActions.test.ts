import { act } from '@testing-library/react-native';
import {
  aMealPlan,
  aPlannedMeal,
  noMealPlans,
} from '#/test-utils/builders/mealPlan';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { tapUndo } from '#/test-utils/undo';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { usePlannedMeals } from '#entities/mealPlan/mealPlanData';
import {
  CreateMealPlanItemDocument,
  DeleteMealPlanItemDocument,
  UpdateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { isRecord } from '#utils/isRecord';
import type { Completion } from '#features/mealPlan/offline/mealPlanWrites';
import { useMealPlanItemActions } from '../useMealPlanItemActions';

const t = translateIn('mealPlan');

const MINTED = /^[a-z][0-9a-z]{23,31}$/;

/** A recipe dinner on `plan-1` on `plannedOn`, as a planner adds it. */
const dinnerOn = (plannedOn: string) => ({
  mealPlanId: 'plan-1',
  meal: { recipeId: 'recipe-1' },
  mealType: 'DINNER' as const,
  plannedOn,
});

/** A recipe dinner the plan holds on its second day. */
const held = (meal: Partial<PlannedMeal> = {}) =>
  aPlannedMeal({
    id: 'mpi-1',
    plannedOn: '2026-09-22',
    recipe: { id: 'recipe-1' },
    customMealName: null,
    ...meal,
  });

/** `plan-1` for a week, holding `meals`. */
const week = (meals: readonly PlannedMeal[] = [held()]) =>
  aMealPlan({
    id: 'plan-1',
    startsOn: '2026-09-21',
    endsOn: '2026-09-27',
    meals,
  });

/** The plan's meals as the device shows them, and the meal writes. */
function onPlan(server: EdgeServer, seed: readonly Seed[] = [week()]) {
  return renderHookOnDevice(
    () => ({
      meals: usePlannedMeals('plan-1'),
      ...useMealPlanItemActions(),
    }),
    { seed, link: server.link },
  ).result;
}

type Rendered = ReturnType<typeof onPlan>;

/** The plan's meals as [id, day]. */
const days = (plan: Rendered) =>
  plan.current.meals.map(meal => [meal.id, meal.plannedOn]);

const createsSent = (server: EdgeServer) =>
  server.requestsFor(CreateMealPlanItemDocument).map(({ input }) => input);

/** The id the client minted for the meal it sent first. */
const mintedId = (server: EdgeServer): string => {
  const [sent] = createsSent(server);
  return isRecord(sent) && typeof sent.id === 'string' ? sent.id : '';
};

/** The server queueing what it is sent, as the offline queue answers. */
const queueing = () =>
  new EdgeServer()
    .answers(CreateMealPlanItemDocument, { createMealPlanItem: null })
    .answers(UpdateMealPlanItemDocument, { updateMealPlanItem: null })
    .answers(DeleteMealPlanItemDocument, { deleteMealPlanItem: null });

beforeEach(() => {
  jest.clearAllMocks();
});

describe('createItem', () => {
  it('puts the meal on the plan at once, on the day picked, sent under a minted id', async () => {
    const server = new EdgeServer();
    const plan = onPlan(server);
    expect(plan.current.creating).toBe(false);

    act(() => {
      void plan.current.createItem(dinnerOn('2026-09-23'));
    });
    await server.receives(CreateMealPlanItemDocument);

    const id = mintedId(server);
    expect(createsSent(server)).toEqual([
      {
        id,
        mealPlanId: 'plan-1',
        meal: { recipeId: 'recipe-1' },
        mealType: 'DINNER',
        plannedOn: '2026-09-23',
      },
    ]);
    expect(id).toMatch(MINTED);
    expect(days(plan)).toEqual([
      ['mpi-1', '2026-09-22'],
      [id, '2026-09-23'],
    ]);
  });

  // The API refuses a meal outside its plan's days; both ends are days of it.
  it.each([
    ['its first day', '2026-09-21', '2026-09-21'],
    ['its last day', '2026-09-27', '2026-09-27'],
    ['a day before it, onto its first', '2026-09-20', '2026-09-21'],
    ['a day after it, onto its last', '2026-09-30', '2026-09-27'],
  ])('sends a meal on %s', async (_label, picked, sentDay) => {
    const server = queueing();
    const plan = onPlan(server, [week([])]);

    await act(async () => {
      await plan.current.createItem(dinnerOn(picked));
    });

    expect(createsSent(server)).toEqual([
      expect.objectContaining({ plannedOn: sentDay }),
    ]);
    expect(plan.current.meals.map(meal => meal.plannedOn)).toEqual([sentDay]);
  });

  it('sends the picked day as it is when the device does not hold the plan', async () => {
    const server = queueing();
    const plan = onPlan(server, [noMealPlans]);

    await act(async () => {
      await plan.current.createItem(dinnerOn('2026-09-30'));
    });

    expect(createsSent(server)).toEqual([
      expect.objectContaining({ plannedOn: '2026-09-30' }),
    ]);
  });

  // An edit queued behind the create states the version a new row starts at.
  it('keeps a queued meal on the plan, open, and edits it at the first version', async () => {
    const server = queueing();
    const plan = onPlan(server);

    let created: boolean | undefined;
    await act(async () => {
      created = await plan.current.createItem({
        mealPlanId: 'plan-1',
        meal: { customMealName: 'Leftovers' },
        mealType: 'LUNCH',
        plannedOn: '2026-09-24',
      });
    });
    const id = mintedId(server);
    await act(async () => {
      await plan.current.toggleCompleted(id);
    });

    expect(created).toBe(true);
    expect(plan.current.meals).toEqual([
      held(),
      aPlannedMeal({
        id,
        plannedOn: '2026-09-24',
        mealType: 'LUNCH',
        customMealName: 'Leftovers',
        isCompleted: true,
      }),
    ]);
    expect(server.requestsFor(UpdateMealPlanItemDocument)).toEqual([
      { input: expect.objectContaining({ id, version: 1 }) },
    ]);
    expect(toastService.error).not.toHaveBeenCalled();
  });

  it('shows one toast of its own, returns false and takes the meal off on a refusal', async () => {
    const server = new EdgeServer().answers(CreateMealPlanItemDocument, {
      createMealPlanItem: {
        __typename: 'ConflictError',
        code: 'CONFLICT',
        message: 'Conflict',
      },
    });
    const plan = onPlan(server);

    let created: boolean | undefined;
    await act(async () => {
      created = await plan.current.createItem(dinnerOn('2026-09-23'));
    });

    expect(created).toBe(false);
    // The app's copy for the code, never the server's `message`, and
    // `CONFLICT` is a state refusal, never "changed somewhere else".
    expect(toastService.error).toHaveBeenCalledTimes(1);
    expect(toastService.error).not.toHaveBeenCalledWith(
      t('errors.codes.versionConflict'),
    );
    expect(toastService.error).not.toHaveBeenCalledWith('Conflict');
    expect(days(plan)).toEqual([['mpi-1', '2026-09-22']]);
  });

  // A recipe meal is unique on (plan, date, meal type, recipe): adding one the
  // plan already holds answers with the held row, under its own id.
  it('shows only the meal the plan already held when the server answers with it', async () => {
    const server = new EdgeServer().answers(CreateMealPlanItemDocument, {
      createMealPlanItem: {
        __typename: 'CreateMealPlanItemPayload',
        mealPlanItem: {
          id: 'mpi-1',
          mealPlanId: 'plan-1',
          plannedOn: '2026-09-22',
        },
        mealPlan: null,
      },
    });
    const plan = onPlan(server);

    await act(async () => {
      await plan.current.createItem(dinnerOn('2026-09-22'));
    });

    expect(mintedId(server)).toMatch(MINTED);
    expect(plan.current.meals.map(meal => meal.id)).toEqual(['mpi-1']);
  });
});

describe('toggleCompleted', () => {
  const completing = () =>
    new EdgeServer().answers(UpdateMealPlanItemDocument, {
      updateMealPlanItem: {
        __typename: 'UpdateMealPlanItemPayload',
        mealPlanItem: { id: 'mpi-1', mealPlanId: 'plan-1', isCompleted: true },
        mealPlan: null,
      },
    });

  // The server draws the pantry, so a queued completion has drawn nothing yet.
  it.each([
    ['a completed meal', completing, {}, t('toasts.mealCompleted')],
    [
      'a recipe meal cooked from the pantry',
      completing,
      { shouldDeductFromPantry: true },
      t('toasts.mealCompletedDeducted'),
    ],
    [
      'a pantry that updates once it syncs',
      queueing,
      { shouldDeductFromPantry: true },
      t('toasts.mealCompletedQueued'),
    ],
  ])('says so for %s', async (_label, answering, cooked, copy) => {
    const plan = onPlan(answering());

    let stands: Completion | null | undefined;
    await act(async () => {
      stands = await plan.current.toggleCompleted('mpi-1', cooked);
    });

    expect(stands).toMatchObject({ completed: true });
    expect(toastService.success).toHaveBeenCalledTimes(1);
    expect(toastService.success).toHaveBeenCalledWith(copy);
  });

  it('reopens a completed meal without a word', async () => {
    const plan = onPlan(queueing(), [week([held({ isCompleted: true })])]);

    let stands: Completion | null | undefined;
    await act(async () => {
      stands = await plan.current.toggleCompleted('mpi-1');
    });

    expect(stands).toMatchObject({ completed: false });
    expect(plan.current.meals.map(meal => meal.isCompleted)).toEqual([false]);
    expect(toastService.success).not.toHaveBeenCalled();
  });

  it('answers null, saying nothing of a completion, when refused', async () => {
    const server = new EdgeServer().answers(UpdateMealPlanItemDocument, {
      updateMealPlanItem: { __typename: 'ForbiddenError', code: 'FORBIDDEN' },
    });
    const plan = onPlan(server);

    let stands: Completion | null | undefined;
    await act(async () => {
      stands = await plan.current.toggleCompleted('mpi-1');
    });

    expect(stands).toBeNull();
    expect(toastService.success).not.toHaveBeenCalled();
  });
});

describe('deleteItem', () => {
  const twoDinners = () => week([held(), held({ id: 'mpi-2' })]);

  it('takes the meal off the plan at once, and answers true while it waits to be sent', async () => {
    const server = queueing();
    const plan = onPlan(server, [twoDinners()]);

    let removed: boolean | undefined;
    await act(async () => {
      removed = await plan.current.deleteItem('mpi-1');
    });

    expect(removed).toBe(true);
    expect(server.requestsFor(DeleteMealPlanItemDocument)).toEqual([
      { input: { id: 'mpi-1' } },
    ]);
    expect(days(plan)).toEqual([['mpi-2', '2026-09-22']]);
  });

  it('names the meal it took off, and Undo plans it again as it was', async () => {
    const server = queueing();
    const soup = {
      recipe: null,
      customMealName: 'Soup',
      mealType: 'LUNCH' as const,
      servings: 3,
      calories: 320,
      notes: 'No cream',
    };
    const plan = onPlan(server, [week([held(soup)])]);

    await act(async () => {
      await plan.current.deleteItem('mpi-1');
    });
    expect(toastService.success).toHaveBeenCalledWith(
      t('mealPlanItem.removed', { name: 'Soup' }),
      expect.anything(),
    );
    await tapUndo();

    expect(plan.current.meals).toEqual([
      held({ ...soup, id: mintedId(server) }),
    ]);
    expect(mintedId(server)).toMatch(MINTED);
  });

  // Planned again as completed, it would take from the pantry a second time.
  it('offers no Undo for a completed meal', async () => {
    const plan = onPlan(queueing(), [week([held({ isCompleted: true })])]);

    await act(async () => {
      await plan.current.deleteItem('mpi-1');
    });

    expect(toastService.success).toHaveBeenCalledTimes(1);
    expect(toastService.success).toHaveBeenCalledWith(
      expect.any(String),
      undefined,
    );
  });

  it('counts a meal that is already gone as deleted', async () => {
    const server = new EdgeServer().answers(DeleteMealPlanItemDocument, {
      deleteMealPlanItem: { __typename: 'NotFoundError', code: 'NOT_FOUND' },
    });
    const plan = onPlan(server);

    let removed: boolean | undefined;
    await act(async () => {
      removed = await plan.current.deleteItem('mpi-1');
    });

    expect(removed).toBe(true);
    expect(toastService.error).not.toHaveBeenCalled();
    expect(plan.current.meals).toEqual([]);
  });

  it('answers false, says so once and puts the meal back when refused', async () => {
    const server = new EdgeServer().answers(DeleteMealPlanItemDocument, {
      deleteMealPlanItem: { __typename: 'ForbiddenError', code: 'FORBIDDEN' },
    });
    const plan = onPlan(server, [twoDinners()]);

    let removed: boolean | undefined;
    await act(async () => {
      removed = await plan.current.deleteItem('mpi-1');
    });

    expect(removed).toBe(false);
    expect(toastService.error).toHaveBeenCalledTimes(1);
    expect(plan.current.meals.map(meal => meal.id)).toEqual(['mpi-1', 'mpi-2']);
  });
});
