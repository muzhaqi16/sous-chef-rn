import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { noMealPlans } from '#/test-utils/builders/mealPlan';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useHeldMealPlans } from '#entities/mealPlan/mealPlanData';
import { CreateMealPlanDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import { alertService } from '#services/alertService';
import { useCreateMealPlan } from '../mealPlanCreates';

/** A week's plan as the create form sends it. */
const weekPlan = (name: string) => ({
  name,
  planType: 'WEEKLY' as const,
  startsOn: '2025-06-01',
  endsOn: '2025-06-07',
});

/** The plans a device that held none shows, and the create. */
const onNoPlans = (server: EdgeServer) =>
  renderHookOnDevice(
    () => ({
      planNames: useHeldMealPlans({ active: true, offline: false }).plans?.map(
        plan => plan.name,
      ),
      ...useCreateMealPlan(),
    }),
    { seed: [anAccount({ id: 'user-1' }), noMealPlans], link: server.link },
  ).result;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('createMealPlan', () => {
  it('shows the plan at once, sent under a minted id', async () => {
    const server = new EdgeServer();
    const plans = onNoPlans(server);
    expect(plans.current.creating).toBe(false);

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
      const plans = onNoPlans(answering());

      let created: unknown;
      await act(async () => {
        created = await plans.current.createMealPlan(weekPlan('Week Plan'));
      });

      expect(created).toEqual({ status, leftOut: [] });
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
    const plans = onNoPlans(server);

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
