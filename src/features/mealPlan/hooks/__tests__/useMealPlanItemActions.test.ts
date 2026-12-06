import { toastService } from '#services/toastService';
import { act } from '@testing-library/react-native';
import type {
  MockDataFor,
  MockedResponse,
  MockFor,
} from '#/test-utils/apolloMockProvider';
import {
  inputOf,
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { settledInAct } from '#/test-utils/settledInAct';
import {
  CreateMealPlanItemDocument,
  UpdateMealPlanItemDocument,
  DeleteMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import {
  heldPlanMeal,
  heldPlanMeals,
} from '#features/mealPlan/offline/useRowMealPlans';
import type { MealPlanItemRow } from '#entities/mealPlan/mealPlanRows.generated';
import {
  ErrorCode,
  MealType,
  TopLevelErrorCode,
  type CreateMealPlanItemInput,
} from '#graphql/generated/schemaTypes';
import { getVersionConflictMessage } from '#utils/errors/versionConflict';
import {
  landPlans,
  planRow,
  recipeDinner,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { useMealPlanItemActions } from '../useMealPlanItemActions';

const PLAN_ID = 'plan-1';
const WEEK = { startDate: '2026-09-21', endDate: '2026-09-27' };

/** A meal as its row holds it. */
const fullItem = (overrides: Partial<MealPlanItemRow> = {}): MealPlanItemRow =>
  recipeDinner({
    id: 'mpi-1',
    version: 3,
    mealPlanId: PLAN_ID,
    servings: 1,
    date: '2026-09-22',
    recipe: { __typename: 'Recipe', version: 1, id: 'r-1' },
    ...overrides,
  });

/** The plan's days and its meals, held as the feed holds them. */
const landPlan = (
  meals: MealPlanItemRow[] = [],
  bounds: { startDate: string; endDate: string } = WEEK,
) => landPlans([planRow({ id: PLAN_ID, ...bounds })], meals);

/** The plan's meals as the device holds them: [id, day]. */
const planMeals = () =>
  heldPlanMeals(PLAN_ID).map(meal => [meal.id, meal.date]);

/** The server creating the meal under the id the client minted, as it does. */
const createdAsSent = () =>
  recordMock(CreateMealPlanItemDocument, {
    dataFor: (vars): MockDataFor<typeof CreateMealPlanItemDocument> => ({
      createMealPlanItem: {
        __typename: 'CreateMealPlanItemPayload',
        mealPlanItem: {
          id: String(inputOf(vars).id),
          date: String(inputOf(vars).date),
          mealPlanId: PLAN_ID,
        },
        mealPlan: { id: PLAN_ID, ...WEEK },
      },
    }),
  });

const DINNER: Omit<CreateMealPlanItemInput, 'date'> = {
  mealPlanId: PLAN_ID,
  meal: { recipeId: 'r-1' },
  mealType: MealType.Dinner,
};

/** A hand-built answer to `UpdateMealPlanItem`, recording what it was sent. */
function updateAnswering(
  result: MockFor<typeof UpdateMealPlanItemDocument>['result'],
) {
  const fired: Array<Record<string, unknown>> = [];
  const mock: MockFor<typeof UpdateMealPlanItemDocument> = {
    request: {
      query: UpdateMealPlanItemDocument,
      variables: vars => {
        fired.push(vars);
        return true;
      },
    },
    maxUsageCount: Number.POSITIVE_INFINITY,
    result,
  };
  return { fired, mock };
}

const renderActions = (mocks: MockedResponse[]) =>
  renderHookWithApollo(() => useMealPlanItemActions(), {
    operationMocks: mocks,
  });

const mockToastSuccess = jest.mocked(toastService.success);
const mockToastError = jest.mocked(toastService.error);

beforeEach(() => {
  jest.clearAllMocks();
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
  jest.restoreAllMocks();
});

describe('useMealPlanItemActions', () => {
  it('reports no create in flight initially', () => {
    const { result } = renderActions([]);

    expect(result.current.creating).toBe(false);
  });

  describe('createItem', () => {
    it('returns true on success, having sent the day as picked under a minted id', async () => {
      const create = createdAsSent();
      landPlan([fullItem({ id: 'mpi-held' })]);
      const { result } = renderActions([create.mock]);

      let created!: Awaited<ReturnType<typeof result.current.createItem>>;
      created = await settledInAct(() =>
        result.current.createItem({
          ...DINNER,
          date: '2026-09-23',
        }),
      );

      expect(created).toBe(true);
      expect(create.fired).toEqual([
        {
          input: {
            ...DINNER,
            date: '2026-09-23',
            id: expect.stringMatching(/^[a-z][0-9a-z]{23,31}$/),
          },
        },
      ]);
      const mintedId = String(inputOf(create.fired[0]!).id);
      // The answer restates the plan's own fields, not its meals: the list is
      // the edge writers', so the held meal stays and the new one follows it.
      expect(planMeals()).toEqual([
        ['mpi-held', '2026-09-22'],
        [mintedId, '2026-09-23'],
      ]);
    });

    // Both ends are days of the plan: neither is moved.
    it.each(['2026-09-21', '2026-09-27'])(
      'sends a meal on %s, a boundary day of the plan, as that day',
      async day => {
        const create = createdAsSent();
        landPlan();
        const { result } = renderActions([create.mock]);

        await settledInAct(() =>
          result.current.createItem({ ...DINNER, date: day }),
        );

        expect(inputOf(create.fired[0]!).date).toBe(day);
      },
    );

    // The API refuses a meal outside its plan's days.
    it.each([
      ['before the plan', '2026-09-20', '2026-09-21'],
      ['after the plan', '2026-09-30', '2026-09-27'],
    ])(
      'brings a day %s onto the nearest day of the plan',
      async (_label, picked, sent) => {
        const create = createdAsSent();
        landPlan();
        const { result } = renderActions([create.mock]);

        await settledInAct(() =>
          result.current.createItem({ ...DINNER, date: picked }),
        );

        expect(inputOf(create.fired[0]!).date).toBe(sent);
        // The row the user sees is on the day that was sent.
        expect(planMeals()?.map(([, day]) => day)).toEqual([sent]);
      },
    );

    it('sends the picked day as it is when the device does not hold the plan', async () => {
      const create = createdAsSent();
      const { result } = renderActions([create.mock]);

      await settledInAct(() =>
        result.current.createItem({ ...DINNER, date: '2026-09-30' }),
      );

      expect(inputOf(create.fired[0]!).date).toBe('2026-09-30');
    });

    it('puts the meal on the plan at version 1 while its create is queued', async () => {
      // The offline queue resolves a queued write with its payload field null.
      const create = recordMock(CreateMealPlanItemDocument, {
        data: { createMealPlanItem: null },
      });
      landPlan([fullItem({ id: 'mpi-held' })]);
      const { result } = renderActions([create.mock]);

      let created: boolean | undefined;
      created = await settledInAct(() =>
        result.current.createItem({
          mealPlanId: PLAN_ID,
          meal: { customMealName: 'Leftovers' },
          mealType: MealType.Lunch,
          date: '2026-09-24',
          servings: 2,
        }),
      );

      expect(created).toBe(true);
      const mintedId = String(inputOf(create.fired[0]!).id);
      // Appended as an edge: the plan's other meals stay.
      expect(planMeals()).toEqual([
        ['mpi-held', '2026-09-22'],
        [mintedId, '2026-09-24'],
      ]);
      // What the server gives a new row, so an edit queued behind this create
      // has a version to state.
      expect(heldPlanMeal(mintedId)).toMatchObject({
        version: 1,
        date: '2026-09-24',
        mealType: MealType.Lunch,
        customMealName: 'Leftovers',
        servings: 2,
        isCompleted: false,
        recipe: null,
      });
      expect(mockToastError).not.toHaveBeenCalled();
    });

    it('shows one localized error toast, returns false and takes the meal back off the plan on failure', async () => {
      const create = recordMock(CreateMealPlanItemDocument, {
        data: {
          createMealPlanItem: {
            __typename: 'ConflictError',
            code: ErrorCode.Conflict,
            message: 'Conflict',
          },
        },
      });

      landPlan([fullItem({ id: 'mpi-held' })]);
      const { result } = renderActions([create.mock]);

      let created!: Awaited<ReturnType<typeof result.current.createItem>>;
      created = await settledInAct(() =>
        result.current.createItem({
          ...DINNER,
          date: '2026-09-23',
        }),
      );

      expect(created).toBe(false);
      // The app's copy for the code, never the server's `message`.
      expect(mockToastError).toHaveBeenCalledTimes(1);
      // `CONFLICT` is a state refusal, never "changed somewhere else".
      expect(mockToastError).not.toHaveBeenCalledWith(
        getVersionConflictMessage(),
      );
      expect(mockToastError).not.toHaveBeenCalledWith('Conflict');
      const mintedId = String(inputOf(create.fired[0]!).id);
      expect(planMeals()).toEqual([['mpi-held', '2026-09-22']]);
      expect(heldPlanMeal(mintedId)).toBeNull();
    });
  });

  describe('toggleCompleted', () => {
    const completedAs = (version: number, isCompleted: boolean = true) =>
      recordMock(UpdateMealPlanItemDocument, {
        data: {
          updateMealPlanItem: {
            __typename: 'UpdateMealPlanItemPayload',
            mealPlanItem: { id: 'mpi-1', isCompleted, version },
          },
        },
      });

    it('marks the meal completed at the version the row holds, and shows a toast', async () => {
      const update = completedAs(4);
      landPlan([fullItem({ version: 3 })]);
      const { result } = renderActions([update.mock]);

      let toggled: boolean | undefined;
      toggled = await settledInAct(() =>
        result.current.toggleCompleted('mpi-1'),
      );

      expect(toggled).toBe(true);
      expect(update.fired).toEqual([
        {
          input: {
            id: 'mpi-1',
            isCompleted: true,
            completedAt: expect.any(String),
            version: 3,
          },
        },
      ]);
      // The answer's version is the row's from here on.
      expect(heldPlanMeal('mpi-1')).toMatchObject({
        isCompleted: true,
        version: 4,
      });
      expect(mockToastSuccess).toHaveBeenCalledWith('Meal completed!');
    });

    it('states what was cooked beside the version when marking complete', async () => {
      const update = completedAs(4);
      landPlan([fullItem({ version: 3 })]);
      const { result } = renderActions([update.mock]);

      await settledInAct(() =>
        result.current.toggleCompleted('mpi-1', {
          deductFromPantry: true,
          servings: 3,
          notes: 'extra garlic',
        }),
      );

      expect(update.fired).toEqual([
        {
          input: {
            id: 'mpi-1',
            isCompleted: true,
            completedAt: expect.any(String),
            deductFromPantry: true,
            servings: 3,
            notes: 'extra garlic',
            version: 3,
          },
        },
      ]);
    });

    it('shows deduction toast when deductFromPantry is true', async () => {
      const update = completedAs(4);
      landPlan([fullItem()]);
      const { result } = renderActions([update.mock]);

      await settledInAct(() =>
        result.current.toggleCompleted('mpi-1', {
          deductFromPantry: true,
        }),
      );

      expect(mockToastSuccess).toHaveBeenCalledWith(
        'Meal completed! Pantry items deducted.',
      );
    });

    // The server draws the pantry, so a queued completion has drawn nothing yet.
    it('says the pantry updates once it syncs while the completion is queued', async () => {
      const queued = recordMock(UpdateMealPlanItemDocument, {
        data: { updateMealPlanItem: null },
      });
      landPlan([fullItem()]);
      const { result } = renderActions([queued.mock]);

      await settledInAct(() =>
        result.current.toggleCompleted('mpi-1', { deductFromPantry: true }),
      );

      expect(mockToastSuccess).toHaveBeenCalledWith(
        'Meal completed. Your pantry updates when it syncs.',
      );
      expect(mockToastSuccess).not.toHaveBeenCalledWith(
        'Meal completed! Pantry items deducted.',
      );
    });

    it('un-completes at the held version, without a toast', async () => {
      const update = completedAs(8, false);
      landPlan([
        fullItem({
          isCompleted: true,
          completedAt: '2026-09-22T18:00:00.000Z',
          version: 7,
        }),
      ]);
      const { result } = renderActions([update.mock]);

      await settledInAct(() => result.current.toggleCompleted('mpi-1'));

      expect(update.fired).toEqual([
        {
          input: {
            id: 'mpi-1',
            isCompleted: false,
            completedAt: null,
            version: 7,
          },
        },
      ]);
      expect(mockToastSuccess).not.toHaveBeenCalled();
    });

    const staleVersionRefusals: Array<
      [string, MockFor<typeof UpdateMealPlanItemDocument>['result']]
    > = [
      [
        'the VERSION_CONFLICT member',
        {
          data: {
            updateMealPlanItem: {
              __typename: 'ConflictError',
              code: ErrorCode.VersionConflict,
              message: 'raw server English',
            },
          },
        },
      ],
      [
        'a top-level VERSION_CONFLICT',
        {
          data: null,
          errors: [
            {
              message: 'raw server English',
              extensions: { code: TopLevelErrorCode.VersionConflict },
            },
          ],
        },
      ],
    ];

    // Another member changed the meal since it was read: the feed brings theirs.
    it.each(staleVersionRefusals)(
      'puts the meal back when refused with %s',
      async (_label, refusal) => {
        landPlan([fullItem({ version: 3 })]);
        const update = updateAnswering(refusal);
        const { result } = renderActions([update.mock]);

        let toggled: boolean | undefined;
        toggled = await settledInAct(() =>
          result.current.toggleCompleted('mpi-1'),
        );

        expect(toggled).toBe(false);
        expect(update.fired).toEqual([
          {
            input: {
              id: 'mpi-1',
              isCompleted: true,
              completedAt: expect.any(String),
              version: 3,
            },
          },
        ]);
        expect(mockToastError).toHaveBeenCalledTimes(1);
        expect(mockToastError).toHaveBeenCalledWith(
          getVersionConflictMessage(),
        );
        expect(mockToastSuccess).not.toHaveBeenCalled();
        expect(heldPlanMeal('mpi-1')).toMatchObject({
          isCompleted: false,
          completedAt: null,
          version: 3,
        });
      },
    );

    it('puts the meal back on any other refusal', async () => {
      landPlan([fullItem({ version: 3 })]);
      const update = updateAnswering({
        data: {
          updateMealPlanItem: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
            message: 'raw server English',
          },
        },
      });
      const { result } = renderActions([update.mock]);

      let toggled: boolean | undefined;
      toggled = await settledInAct(() =>
        result.current.toggleCompleted('mpi-1'),
      );

      expect(toggled).toBe(false);
      expect(heldPlanMeal('mpi-1')).toMatchObject({
        isCompleted: false,
        version: 3,
      });
      expect(mockToastError).toHaveBeenCalledTimes(1);
    });
  });

  describe('deleteItem', () => {
    const deleted = (held = false) =>
      recordMock(DeleteMealPlanItemDocument, {
        data: {
          deleteMealPlanItem: {
            __typename: 'DeleteMealPlanItemPayload',
            mealPlanItem: { id: 'mpi-1' },
          },
        },
        held,
      });

    it('takes the meal off the plan before the server answers, and returns true on success', async () => {
      const del = deleted(true);
      landPlan([fullItem(), fullItem({ id: 'mpi-2' })]);
      const { result } = renderActions([del.mock]);

      let pending: Promise<boolean> | undefined;
      act(() => {
        pending = result.current.deleteItem('mpi-1');
      });
      // Local-first: gone at once, while the request is still in flight.
      expect(planMeals()).toEqual([['mpi-2', '2026-09-22']]);

      let removed: boolean | undefined;
      await settledInAct(async () => {
        del.release();
        removed = await pending;
      });

      expect(removed).toBe(true);
      expect(del.fired).toEqual([{ input: { id: 'mpi-1' } }]);
      expect(planMeals()).toEqual([['mpi-2', '2026-09-22']]);
      expect(heldPlanMeal('mpi-1')).toBeNull();
    });

    it('counts a meal that is already gone as deleted', async () => {
      const del = recordMock(DeleteMealPlanItemDocument, {
        data: {
          deleteMealPlanItem: {
            __typename: 'NotFoundError',
            code: ErrorCode.NotFound,
          },
        },
      });

      landPlan([fullItem()]);
      const { result } = renderActions([del.mock]);

      let removed: boolean | undefined;
      removed = await settledInAct(() => result.current.deleteItem('mpi-1'));

      expect(removed).toBe(true);
      expect(mockToastError).not.toHaveBeenCalled();
      expect(planMeals()).toEqual([]);
    });

    it('returns false and puts the meal back on the plan on failure', async () => {
      const del = recordMock(DeleteMealPlanItemDocument, {
        data: {
          deleteMealPlanItem: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
          },
        },
      });

      landPlan([fullItem(), fullItem({ id: 'mpi-2' })]);
      const { result } = renderActions([del.mock]);

      let removed: boolean | undefined;
      removed = await settledInAct(() => result.current.deleteItem('mpi-1'));

      expect(removed).toBe(false);
      expect(mockToastError).toHaveBeenCalledTimes(1);
      // Restored as an edge, complete for the screen's readers.
      expect(planMeals()).toEqual(
        expect.arrayContaining([
          ['mpi-1', '2026-09-22'],
          ['mpi-2', '2026-09-22'],
        ]),
      );
      expect(planMeals()).toHaveLength(2);
      expect(heldPlanMeal('mpi-1')).toMatchObject({ id: 'mpi-1', version: 3 });
    });
  });
});
