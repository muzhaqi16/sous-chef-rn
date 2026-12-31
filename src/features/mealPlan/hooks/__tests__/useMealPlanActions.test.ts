import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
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
import {
  useHeldMealPlan,
  useHeldMealPlans,
  usePlannedMeals,
} from '#entities/mealPlan/mealPlanData';
import {
  CreateMealPlanDocument,
  DeleteMealPlanDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { useCreateMealPlan } from '#features/mealPlan/offline/mealPlanCreates';
import { alertService } from '#services/alertService';
import { useMealPlanActions } from '../useMealPlanActions';

/** A week's plan as the create form sends it. */
const weekPlan = (name: string) => ({
  name,
  planType: 'WEEKLY' as const,
  startsOn: '2025-06-01',
  endsOn: '2025-06-07',
});

/** `plan-1`, holding one meal. */
const heldPlan = aMealPlan({
  id: 'plan-1',
  name: 'Week Plan',
  meals: [aPlannedMeal({ id: 'mpi-1' })],
});

/** The plans the device shows, `plan-1` and its meals, and the plan writes. */
function onPlans(server: EdgeServer, seed: readonly Seed[]) {
  return renderHookOnDevice(
    () => ({
      planNames: useHeldMealPlans({ active: true, offline: false }).plans?.map(
        plan => plan.name,
      ),
      plan: useHeldMealPlan('plan-1').plan?.name ?? null,
      meals: usePlannedMeals('plan-1').map(meal => meal.id),
      ...useCreateMealPlan(),
      ...useMealPlanActions(),
    }),
    { seed: [anAccount({ id: 'user-1' }), ...seed], link: server.link },
  ).result;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('createMealPlan', () => {
  it('shows the plan at once, sent under a minted id', async () => {
    const server = new EdgeServer();
    const plans = onPlans(server, [noMealPlans]);
    expect(plans.current.creating).toBe(false);
    expect(plans.current.deleting).toBe(false);

    act(() => {
      void plans.current.createMealPlan(weekPlan('Camping'));
    });
    await server.receives(CreateMealPlanDocument);

    expect(server.requestsFor(CreateMealPlanDocument)).toEqual([
      {
        input: {
          name: 'Camping',
          planType: 'WEEKLY',
          startsOn: '2025-06-01',
          endsOn: '2025-06-07',
          id: expect.stringMatching(
            /^(?:[a-z][0-9a-z]{23,31}|[0-9a-fA-F]{24})$/,
          ),
        },
      },
    ]);
    expect(plans.current.planNames).toEqual(['Camping']);
  });

  it.each([
    [
      'applied once the server creates it',
      () =>
        new EdgeServer().answers(CreateMealPlanDocument, {
          createMealPlan: { __typename: 'CreateMealPlanPayload' },
        }),
      'applied',
    ],
    [
      'queued while it waits to be sent',
      () =>
        new EdgeServer().answers(CreateMealPlanDocument, {
          createMealPlan: null,
        }),
      'queued',
    ],
  ])(
    'reports the plan %s, alerting nothing',
    async (_label, answering, status) => {
      const plans = onPlans(answering(), [noMealPlans]);

      let created: unknown;
      await act(async () => {
        created = await plans.current.createMealPlan(weekPlan('Week Plan'));
      });

      expect(created).toEqual({ status });
      expect(alertService.alert).not.toHaveBeenCalled();
    },
  );

  it('hands a refusal back unshown, and takes the plan off, when the caller presents it', async () => {
    const server = new EdgeServer().answers(CreateMealPlanDocument, {
      createMealPlan: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        issues: [{ path: 'input.name' }],
      },
    });
    const plans = onPlans(server, [noMealPlans]);

    let created: unknown;
    await act(async () => {
      created = await plans.current.createMealPlan(weekPlan('X'), {
        present: 'none',
      });
    });

    expect(created).toEqual({
      status: 'failed',
      failure: expect.objectContaining({ code: 'VALIDATION_FAILED' }),
    });
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(plans.current.planNames).toEqual([]);
  });
});

describe('deleteMealPlan', () => {
  it('takes the plan and its meals off, and answers true', async () => {
    const server = new EdgeServer().answers(DeleteMealPlanDocument, {
      deleteMealPlan: {
        __typename: 'DeleteMealPlanPayload',
        mealPlan: { id: 'plan-1' },
      },
    });
    const plans = onPlans(server, [heldPlan]);

    let deleted: boolean | undefined;
    await act(async () => {
      deleted = await plans.current.deleteMealPlan('plan-1');
    });

    expect(deleted).toBe(true);
    expect(server.requestsFor(DeleteMealPlanDocument)).toEqual([
      { input: { id: 'plan-1' } },
    ]);
    expect(plans.current.plan).toBeNull();
    expect(plans.current.meals).toEqual([]);
  });

  it('counts a plan that is already gone as deleted, saying nothing', async () => {
    const server = new EdgeServer().answers(DeleteMealPlanDocument, {
      deleteMealPlan: { __typename: 'NotFoundError', code: 'NOT_FOUND' },
    });
    const plans = onPlans(server, [heldPlan]);

    let deleted: boolean | undefined;
    await act(async () => {
      deleted = await plans.current.deleteMealPlan('plan-1');
    });

    expect(deleted).toBe(true);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(plans.current.plan).toBeNull();
  });

  it('puts the plan and its meals back, and reports once, when refused', async () => {
    const server = new EdgeServer().answers(DeleteMealPlanDocument, {
      deleteMealPlan: { __typename: 'ForbiddenError', code: 'FORBIDDEN' },
    });
    const plans = onPlans(server, [heldPlan]);

    let deleted: boolean | undefined;
    await act(async () => {
      deleted = await plans.current.deleteMealPlan('plan-1');
    });

    expect(deleted).toBe(false);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(plans.current.plan).toBe('Week Plan');
    expect(plans.current.meals).toEqual(['mpi-1']);
  });
});
