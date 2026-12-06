import { act } from '@testing-library/react-native';
import {
  ErrorCode,
  MealPlanType,
  TopLevelErrorCode,
  type CreateMealPlanInput,
} from '#graphql/generated/schemaTypes';
import {
  holdMock,
  recordMock,
  renderHookWithApollo,
  type MockDataFor,
  type MockedResponse,
  type MockFor,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  landPlans,
  planRow,
  recipeDinner,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  CreateMealPlanDocument,
  UpdateMealPlanDocument,
  DeleteMealPlanDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import {
  heldMealPlan,
  heldPlanMeals,
} from '#features/mealPlan/offline/useRowMealPlans';
import { mealPlanRows } from '#entities/mealPlan/mealPlanRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { unconfirmedCreates } from '#apollo/offline/unconfirmedCreates';
import { alertService } from '#services/alertService';
import { getVersionConflictMessage } from '#utils/errors/versionConflict';
import { useStore } from '#store';
import { t } from '#i18n';
import { useMealPlanActions } from '../useMealPlanActions';

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  openReplicaForSeeds();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'a@b.c',
      displayName: 'Cook',
      emailVerified: true,
      onBoarded: true,
    },
  });
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ user: null });
  jest.useRealTimers();
});

/** A week's plan as the create form sends it. */
const weekPlan = (name: string): CreateMealPlanInput => ({
  name,
  planType: MealPlanType.Weekly,
  startDate: '2025-06-01',
  endDate: '2025-06-07',
});

const createAnswering = (
  createMealPlan: MockDataFor<typeof CreateMealPlanDocument>['createMealPlan'],
  { held = false }: { held?: boolean } = {},
) => recordMock(CreateMealPlanDocument, { data: { createMealPlan }, held });

const deleteAnswering = (
  deleteMealPlan: MockDataFor<typeof DeleteMealPlanDocument>['deleteMealPlan'],
) => recordMock(DeleteMealPlanDocument, { data: { deleteMealPlan } });

const renderActions = (mocks: MockedResponse[] = []) =>
  renderHookWithApollo(() => useMealPlanActions(), { operationMocks: mocks });

/** The names of the plans the replica holds. */
const heldPlanNames = (): string[] => {
  const store = heldReplica();
  return store
    ? rowDb(store)
        .select()
        .from(mealPlanRows)
        .all()
        .map(plan => plan.name)
    : [];
};

/** `plan-1` at version 3, holding one meal. */
const landPlan = () =>
  landPlans(
    [planRow({ id: 'plan-1', name: 'Week Plan', version: 3 })],
    [recipeDinner({ id: 'mpi-1', mealPlanId: 'plan-1' })],
  );

describe('useMealPlanActions', () => {
  it('returns loading states all false initially', () => {
    const { result } = renderActions();

    expect(result.current.creating).toBe(false);
    expect(result.current.deleting).toBe(false);
  });

  describe('createMealPlan', () => {
    it('sends the plan under a minted id and reports it applied', async () => {
      const create = createAnswering({ __typename: 'CreateMealPlanPayload' });
      const { result } = renderActions([create.mock]);

      const created = await drained(() =>
        result.current.createMealPlan(weekPlan('Week Plan')),
      );

      expect(created).toEqual({ status: 'applied' });
      expect(create.fired).toContainEqual({
        input: {
          ...weekPlan('Week Plan'),
          id: expect.stringMatching(
            /^(?:[a-z][0-9a-z]{23,31}|[0-9a-fA-F]{24})$/,
          ),
        },
      });
    });

    it('shows the plan at once and holds its id unconfirmed until the server answers', async () => {
      const create = createAnswering(
        { __typename: 'CreateMealPlanPayload' },
        { held: true },
      );
      const { result } = renderActions([create.mock]);

      let pending: Promise<unknown> | undefined;
      act(() => {
        pending = result.current.createMealPlan(weekPlan('Camping'));
      });
      await drainTimers();
      const { id } = create.fired[0]?.input as { id: string };

      expect(heldMealPlan(id)).toMatchObject({ name: 'Camping' });
      expect(unconfirmedCreates.has(id)).toBe(true);

      await drained(async () => {
        create.release();
        await pending;
      });

      expect(unconfirmedCreates.has(id)).toBe(false);
    });

    it('reports a null payload as queued, with nothing shown', async () => {
      const { result } = renderActions([createAnswering(null).mock]);

      const created = await drained(() =>
        result.current.createMealPlan(weekPlan('X')),
      );

      expect(created).toEqual({ status: 'queued' });
      expect(alertService.alert).not.toHaveBeenCalled();
    });

    it('hands a refusal back unshown, and takes the plan off, when the caller presents it', async () => {
      const refused = createAnswering({
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        issues: [{ path: 'input.name' }],
      });
      const { result } = renderActions([refused.mock]);

      const created = await drained(() =>
        result.current.createMealPlan(weekPlan('X'), { present: 'none' }),
      );

      expect(created).toEqual({
        status: 'failed',
        failure: expect.objectContaining({ code: ErrorCode.ValidationFailed }),
      });
      expect(alertService.alert).not.toHaveBeenCalled();
      expect(heldPlanNames()).not.toContain('X');
    });
  });

  describe('updateMealPlan', () => {
    it('states the id and the version the row holds, and its answer lands on the row', async () => {
      landPlan();
      const update = recordMock(UpdateMealPlanDocument, {
        data: {
          updateMealPlan: {
            __typename: 'UpdateMealPlanPayload',
            mealPlan: { id: 'plan-1', name: 'Updated', version: 4 },
          },
        },
      });
      const { result } = renderActions([update.mock]);

      const updated = await drained(() =>
        result.current.updateMealPlan('plan-1', { name: 'Updated' }),
      );

      expect(updated).toBe(true);
      // The caller states neither: the id is the argument, the version the row's.
      expect(update.fired).toEqual([
        { input: { id: 'plan-1', name: 'Updated', version: 3 } },
      ]);
      expect(heldMealPlan('plan-1')).toMatchObject({
        name: 'Updated',
        version: 4,
      });
    });

    it('sends nothing for a plan the device does not hold', async () => {
      const update = recordMock(UpdateMealPlanDocument, {
        data: { updateMealPlan: null },
        partial: true,
      });
      const { result } = renderActions([update.mock]);

      const updated = await drained(() =>
        result.current.updateMealPlan('plan-1', { name: 'Updated' }),
      );

      expect(updated).toBe(false);
      expect(update.fired).toEqual([]);
      expect(alertService.alert).toHaveBeenCalledWith(
        t('labels.error'),
        t('errors.saveFailed'),
      );
    });

    const staleVersionRefusals: Array<
      [string, MockFor<typeof UpdateMealPlanDocument>['result']]
    > = [
      [
        'the VERSION_CONFLICT member',
        {
          data: {
            updateMealPlan: {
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

    // Another member renamed the plan since it was read: the feed brings theirs.
    it.each(staleVersionRefusals)(
      'puts the plan back and says the rename was not saved when refused with %s',
      async (_label, refusal) => {
        landPlan();
        const { mock, release } = holdMock<
          MockFor<typeof UpdateMealPlanDocument>
        >({
          request: { query: UpdateMealPlanDocument, variables: () => true },
          result: refusal,
        });
        const { result } = renderActions([mock]);

        let pending: Promise<boolean> | undefined;
        act(() => {
          pending = result.current.updateMealPlan('plan-1', {
            name: 'Renamed',
          });
        });
        await drainTimers();
        // Local-first: the rename shows before the server answers.
        expect(heldMealPlan('plan-1')?.name).toBe('Renamed');

        let updated: boolean | undefined;
        await drained(async () => {
          release();
          updated = await pending;
        });

        expect(updated).toBe(false);
        expect(heldMealPlan('plan-1')).toMatchObject({
          name: 'Week Plan',
          version: 3,
        });
        expect(alertService.alert).toHaveBeenCalledTimes(1);
        expect(alertService.alert).toHaveBeenCalledWith(
          t('errors.changedElsewhereTitle'),
          getVersionConflictMessage(),
        );
      },
    );

    it('puts the plan back on any other refusal', async () => {
      landPlan();
      const update = recordMock(UpdateMealPlanDocument, {
        data: {
          updateMealPlan: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
            message: 'raw server English',
          },
        },
      });
      const { result } = renderActions([update.mock]);

      const updated = await drained(() =>
        result.current.updateMealPlan('plan-1', { name: 'Renamed' }),
      );

      expect(updated).toBe(false);
      expect(heldMealPlan('plan-1')).toMatchObject({
        name: 'Week Plan',
        version: 3,
      });
      expect(alertService.alert).toHaveBeenCalledTimes(1);
    });
  });

  describe('deleteMealPlan', () => {
    it('takes the plan and its meals off, and answers true', async () => {
      landPlan();
      const del = deleteAnswering({
        __typename: 'DeleteMealPlanPayload',
        mealPlan: { id: 'plan-1' },
      });
      const { result } = renderActions([del.mock]);

      const deleted = await drained(() =>
        result.current.deleteMealPlan('plan-1'),
      );

      expect(deleted).toBe(true);
      expect(del.fired).toContainEqual({ input: { id: 'plan-1' } });
      expect(heldMealPlan('plan-1')).toBeNull();
      expect(heldPlanMeals('plan-1')).toEqual([]);
    });

    it.each<
      [
        string,
        MockDataFor<typeof DeleteMealPlanDocument>['deleteMealPlan'],
        boolean,
        number,
      ]
    >([
      [
        'counts a plan that is already gone as deleted',
        { __typename: 'NotFoundError', code: ErrorCode.NotFound },
        true,
        0,
      ],
      [
        'returns false and reports once on a refusal',
        { __typename: 'ForbiddenError', code: ErrorCode.Forbidden },
        false,
        1,
      ],
    ])('%s', async (_name, answer, removed, alerts) => {
      landPlan();
      const { result } = renderActions([deleteAnswering(answer).mock]);

      const deleted = await drained(() =>
        result.current.deleteMealPlan('plan-1'),
      );

      expect(deleted).toBe(removed);
      expect(alertService.alert).toHaveBeenCalledTimes(alerts);
    });

    it('puts the plan back when refused', async () => {
      landPlan();
      const { result } = renderActions([
        deleteAnswering({
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
        }).mock,
      ]);

      await drained(() => result.current.deleteMealPlan('plan-1'));

      expect(heldMealPlan('plan-1')).toMatchObject({ name: 'Week Plan' });
      expect(heldPlanMeals('plan-1').map(meal => meal.id)).toEqual(['mpi-1']);
    });
  });
});
