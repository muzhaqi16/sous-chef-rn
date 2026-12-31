import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  useHeldMealPlan,
  usePlannedMeals,
} from '#entities/mealPlan/mealPlanData';
import { DeleteMealPlanDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useMealPlanActions } from '../useMealPlanActions';

/** `plan-1`, holding one meal. */
const heldPlan = aMealPlan({
  id: 'plan-1',
  name: 'Week Plan',
  meals: [aPlannedMeal({ id: 'mpi-1' })],
});

/** `plan-1` and its meals as the device shows them, and the plan writes. */
const onHeldPlan = (server: EdgeServer) =>
  renderHookOnDevice(
    () => ({
      plan: useHeldMealPlan('plan-1').plan?.name ?? null,
      meals: usePlannedMeals('plan-1').map(meal => meal.id),
      ...useMealPlanActions(),
    }),
    { seed: [anAccount({ id: 'user-1' }), heldPlan], link: server.link },
  ).result;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('deleteMealPlan', () => {
  it('takes the plan and its meals off, and says so', async () => {
    const server = new EdgeServer().answers(DeleteMealPlanDocument, {
      deleteMealPlan: {
        __typename: 'DeleteMealPlanPayload',
        mealPlan: { id: 'plan-1' },
      },
    });
    const plans = onHeldPlan(server);

    await act(async () => {
      await plans.current.deleteMealPlan('plan-1');
    });

    expect(toastService.success).toHaveBeenCalledTimes(1);
    expect(server.requestsFor(DeleteMealPlanDocument)).toEqual([
      { input: { id: 'plan-1' } },
    ]);
    expect(plans.current.plan).toBeNull();
    expect(plans.current.meals).toEqual([]);
  });

  it('counts a plan that is already gone as deleted, alerting nothing', async () => {
    const server = new EdgeServer().answers(DeleteMealPlanDocument, {
      deleteMealPlan: { __typename: 'NotFoundError', code: 'NOT_FOUND' },
    });
    const plans = onHeldPlan(server);

    await act(async () => {
      await plans.current.deleteMealPlan('plan-1');
    });

    expect(toastService.success).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(plans.current.plan).toBeNull();
  });

  it('puts the plan and its meals back, and reports once, when refused', async () => {
    const server = new EdgeServer().answers(DeleteMealPlanDocument, {
      deleteMealPlan: { __typename: 'ForbiddenError', code: 'FORBIDDEN' },
    });
    const plans = onHeldPlan(server);

    await act(async () => {
      await plans.current.deleteMealPlan('plan-1');
    });

    expect(toastService.success).not.toHaveBeenCalled();
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(plans.current.plan).toBe('Week Plan');
    expect(plans.current.meals).toEqual(['mpi-1']);
  });
});
